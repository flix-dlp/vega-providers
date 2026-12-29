// @vega-provider rivestream
// @vega-version 2.1.0
function getSettingsSchema() {
  return [
    {
      key: 'tmdbApiKey',
      label: 'TMDB API Key (Optional)',
      description: 'Leave blank to use the built-in TMDB proxy and default fallback key.',
      type: 'text',
      placeholder: 'Optional custom TMDB v3 API key',
      defaultValue: '',
    },
    {
      key: 'language',
      label: 'Metadata Language',
      description: 'Language used for catalog titles, synopses, and episode names.',
      type: 'select',
      defaultValue: 'en-US',
      options: [
        { label: 'English (en-US)', value: 'en-US' },
        { label: 'Hindi (hi-IN)', value: 'hi-IN' },
        { label: 'Tamil (ta-IN)', value: 'ta-IN' },
        { label: 'Telugu (te-IN)', value: 'te-IN' },
        { label: 'Japanese (ja-JP)', value: 'ja-JP' },
      ],
    },
    {
      key: 'resetDefaults',
      label: 'Reset Settings',
      description: 'Clear saved custom TMDB key and metadata language for this provider.',
      type: 'button',
      buttonLabel: 'Reset',
    },
  ];
}

function onSettingsAction(args) {
  args = args || {};
  if (args.key === 'resetDefaults' && args.providerContext && args.providerContext.kvStore) {
    return args.providerContext.kvStore.clear();
  }
  return Promise.resolve();
}

module.exports = {
  getSettingsSchema: getSettingsSchema,
  onSettingsAction: onSettingsAction,
};
