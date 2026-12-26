import { Post, PostPreview, ProviderContext } from "../types";
import { absoluteUrl, getProviderBaseUrl, parseNuxtData, posterUrl } from "./utils";
import { searchSubjectsH5 } from "./webApi";

type SubjectPreview = {
  detailPath?: string;
  title?: string;
  coverUrl?: string;
  hasResource?: boolean;
  preview?: PostPreview;
};

type SubjectListResponse = {
  code?: number;
  message?: string;
  data?: {
    subjectList?: Array<{
      detailPath?: string;
      title?: string;
      cover?: { url?: string };
      hasResource?: boolean;
      trailer?: { videoAddress?: { url?: string } };
    }>;
  };
};

const pageSize = 18;
const defaultUserAgent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const requestHeaders = {
  Cookie: "token=",
  Accept: "application/json",
  "User-Agent": defaultUserAgent,
  "x-client-info": JSON.stringify({ timezone: "Asia/Colombo" }),
  "x-source": "",
};

function trailerPreview(trailer: unknown): PostPreview | undefined {
  const url = (trailer as { videoAddress?: { url?: unknown } } | null)
    ?.videoAddress?.url;
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return;
  if (/^https?:\/\/[^/?#]*@/i.test(url)) return;
  return { url, type: "video" };
}

function collectSubjectPreviews(value: unknown): Map<string, SubjectPreview> {
  const subjects = new Map<string, SubjectPreview>();
  const visited = new Set<object>();

  function visit(current: unknown): void {
    if (!current || typeof current !== "object" || visited.has(current)) return;
    visited.add(current);

    if ("detailPath" in current && typeof current.detailPath === "string") {
      const cover = "cover" in current ? current.cover : undefined;
      subjects.set(current.detailPath, {
        preview: trailerPreview("trailer" in current ? current.trailer : undefined),
        title:
          "title" in current && typeof current.title === "string"
            ? current.title
            : undefined,
        coverUrl:
          cover &&
          typeof cover === "object" &&
          "url" in cover &&
          typeof cover.url === "string"
            ? cover.url
            : undefined,
        hasResource:
          "hasResource" in current && typeof current.hasResource === "boolean"
            ? current.hasResource
            : undefined,
      });
    }
    Object.values(current).forEach(visit);
  }

  visit(value);
  return subjects;
}

const DETAIL_PREFIXES = ["/moviesDetail/", "/movies/"];

function extractDetailPath(href: string): string | undefined {
  for (const prefix of DETAIL_PREFIXES) {
    if (href.startsWith(prefix)) {
      const slug = href.slice(prefix.length).split(/[?#]/)[0].replace(/\/+$/, "");
      if (slug) return slug;
    }
  }
  return undefined;
}

async function fetchPosts(
  path: string,
  signal: AbortSignal,
  providerContext: ProviderContext,
): Promise<Post[]> {
  const baseUrl = await getProviderBaseUrl();
  const ua = providerContext?.commonHeaders?.["User-Agent"] || defaultUserAgent;
  const fullUrl = absoluteUrl(baseUrl, path);
  const res = await providerContext.axios.get(fullUrl, {
    headers: {
      Cookie: "token=",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      Referer: `${baseUrl}/`,
      "User-Agent": ua,
    },
    signal,
    timeout: 15000,
    validateStatus: () => true,
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`MovieBox Web returned ${res.status}`);
  }

  const html = typeof res.data === "string" ? res.data : String(res.data || "");
  const $ = providerContext.cheerio.load(html);
  const subjects = collectSubjectPreviews(
    parseNuxtData(html, providerContext.cheerio),
  );
  const posts: Post[] = [];
  const seen = new Set<string>();

  $('a[href^="/moviesDetail/"], a[href^="/movies/"]').each((_, element) => {
    const card = $(element);
    const href = card.attr("href") || "";
    const slug = extractDetailPath(href);
    if (!slug || seen.has(slug)) return;
    const subject = subjects.get(slug);
    if (path === "/upcoming" && subject?.hasResource !== true) return;
    if (subject?.hasResource === false) return;

    const image = card.find("img").first();
    const title =
      subject?.title?.trim() ||
      card.find("h2, h3").first().attr("title")?.trim() ||
      image.attr("alt")?.trim() ||
      card.find("h2, h3").first().text().trim() ||
      card
        .attr("title")
        ?.replace(/^go to /i, "")
        .replace(/ detail page$/i, "")
        .trim() ||
      "";
    if (!title) return;

    seen.add(slug);
    posts.push({
      title,
      link: `/moviesDetail/${slug}`,
      image:
        posterUrl(image.attr("data-src") || subject?.coverUrl || image.attr("src")),
      ...(subject?.preview && { preview: subject.preview }),
    });
  });
  return posts.length > 0 ? posts : mapSubjects([...subjects.values()]);
}

function mapSubjects(subjects: SubjectPreview[]): Post[] {
  return subjects
    .filter(
      (subject) =>
        Boolean(subject.detailPath && subject.title) &&
        subject.hasResource !== false,
    )
    .map((subject) => ({
      title: subject.title || "",
      link: `/moviesDetail/${subject.detailPath}`,
      image: posterUrl(subject.coverUrl),
      ...(subject.preview && { preview: subject.preview }),
    }));
}

async function fetchCatalogPage(
  filter: string,
  page: number,
  signal: AbortSignal,
  providerContext: ProviderContext,
): Promise<Post[]> {
  const baseUrl = await getProviderBaseUrl();
  const ua = providerContext?.commonHeaders?.["User-Agent"] || defaultUserAgent;
  const parts = [
    `page=${encodeURIComponent(String(Math.max(1, page)))}`,
    `perPage=${encodeURIComponent(String(pageSize))}`,
  ];
  if (filter === "/newWeb/movie") {
    parts.push("tabId=ONEROOM_MOVIE");
  }

  const fullUrl = absoluteUrl(
    baseUrl,
    `/wefeed-h5api-bff/subject/trending?${parts.join("&")}`,
  );
  const res = await providerContext.axios.get(fullUrl, {
    headers: {
      ...requestHeaders,
      Referer: `${baseUrl}/`,
      Origin: baseUrl,
      "User-Agent": ua,
    },
    signal,
    timeout: 15000,
    validateStatus: () => true,
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`MovieBox Web returned ${res.status}`);
  }

  const payload = (typeof res.data === "string" ? JSON.parse(res.data) : res.data) as SubjectListResponse;
  if (payload.code !== 0) {
    throw new Error(payload.message || "MovieBox Web catalog request failed");
  }
  return mapSubjects(
    (payload.data?.subjectList || []).map((subject) => ({
      detailPath: subject.detailPath,
      title: subject.title,
      coverUrl: subject.cover?.url,
      hasResource: subject.hasResource,
      preview: trailerPreview(subject.trailer),
    })),
  );
}

export const getPosts = async function ({
  filter,
  page,
  signal,
  providerContext,
}: {
  filter: string;
  page: number;
  providerValue: string;
  signal: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  const path = filter || "/";
  if (["/", "/newWeb/movie", "/newWeb/tv-series"].includes(path)) {
    return fetchCatalogPage(path, page, signal, providerContext);
  }
  if (page > 1) return [];
  return fetchPosts(path, signal, providerContext);
};

export const getSearchPosts = async function ({
  searchQuery,
  page,
  signal,
  providerContext,
}: {
  searchQuery: string;
  page: number;
  providerValue: string;
  signal: AbortSignal;
  providerContext: ProviderContext;
}): Promise<Post[]> {
  const query = searchQuery.trim();
  if (page > 1 || !query) return [];
  const ua = providerContext?.commonHeaders?.["User-Agent"] || defaultUserAgent;
  const h5Items = await searchSubjectsH5(query, {
    perPage: 24,
    subjectType: 0,
    userAgent: ua,
    providerContext,
    signal,
  });
  const mappedH5 = mapSubjects(
    h5Items.map((subject) => ({
      detailPath: subject.detailPath,
      title: subject.title,
      coverUrl: subject.cover?.url,
      hasResource: subject.hasResource,
      preview: trailerPreview(subject.trailer),
    })),
  );
  if (mappedH5.length > 0) return mappedH5;
  return fetchPosts(
    `/web/searchResult?keyword=${encodeURIComponent(query)}`,
    signal,
    providerContext,
  );
};
