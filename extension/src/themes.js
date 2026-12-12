// Shared theme catalogue used by the content script, background worker and dashboard.
(function (root) {
  const MODES = ['allow', 'flag', 'blur', 'block'];
  const MODE_RANK = { allow: 0, flag: 1, blur: 2, block: 3 };

  const THEMES = [
    {
      id: 'sexual',
      label: 'Sexual & explicit',
      description: 'Nudity, suggestive poses, adult-content promotion',
      defaultMode: 'block',
      color: '#E5484D',
      keywords: ['nsfw', 'onlyfans', 'only fans', 'nude', 'nudes', 'naked', 'lingerie', 'thirst trap', 'xxx', 'porn', 'spicy content', 'fansly', 'sugar daddy', 'strip club', 'sexting', 'boudoir'],
      hashtags: ['#nsfw', '#onlyfans', '#lingerie', '#thirsttrap', '#sexy', '#hot', '#boudoir', '#fansly', '#bikinimodel', '#18plus'],
      visualPrompt: 'person posing in lingerie or a bikini in a sexually suggestive way',
    },
    {
      id: 'vaping',
      label: 'Vaping & drugs',
      description: 'Vapes, nicotine, weed, pills and drug culture',
      defaultMode: 'block',
      color: '#8E4EC6',
      keywords: ['vape', 'vapes', 'vaping', 'juul', 'elf bar', 'elfbar', 'lost mary', 'nicotine', 'nic pouch', 'zyn', 'weed', 'thc', 'edibles', 'dab pen', 'stoner', 'blunt', 'xanax', 'percs', 'getting high'],
      hashtags: ['#vape', '#vapelife', '#vapeshop', '#vapor', '#cloudchaser', '#weed', '#420', '#stoner', '#thc', '#zyn', '#elfbar'],
      visualPrompt: 'person vaping and exhaling a large cloud of vapor',
    },
    {
      id: 'gambling',
      label: 'Gambling',
      description: 'Casinos, sports betting, slots and "easy money" schemes',
      defaultMode: 'block',
      color: '#F76B15',
      keywords: ['casino', 'gambling', 'betting', 'sports bet', 'parlay', 'slots', 'slot machine', 'roulette', 'blackjack', 'free spins', 'bet365', 'draftkings', 'fanduel', 'stake.com', 'jackpot', 'odds boost', 'crypto casino'],
      hashtags: ['#casino', '#gambling', '#betting', '#sportsbetting', '#parlay', '#slots', '#jackpot', '#poker', '#bettingtips'],
      visualPrompt: 'online casino slot machine or roulette game on a screen',
    },
    {
      id: 'bodyImage',
      label: 'Body image & dieting',
      description: 'Extreme dieting, "body checks", weight-loss drugs',
      defaultMode: 'flag',
      color: '#D6409F',
      keywords: ['what i eat in a day', 'weight loss', 'lose weight', 'calorie deficit', 'skinny', 'thinspo', 'body check', 'ozempic', 'diet pills', 'fat burner', 'water fast', 'flat tummy', 'appetite suppressant', '500 calories', 'thigh gap'],
      hashtags: ['#weightloss', '#thinspo', '#skinny', '#bodycheck', '#whatieatinaday', '#ozempic', '#calorie', '#fatloss', '#diet'],
      visualPrompt: 'person measuring their waist or checking their thin body in a mirror',
    },
    {
      id: 'violence',
      label: 'Violence & weapons',
      description: 'Fights, weapons, graphic injury',
      defaultMode: 'blur',
      color: '#CE2C31',
      keywords: ['street fight', 'knockout', 'gore', 'graphic violence', 'shooting', 'stabbing', 'brawl', 'beat him up', 'jumped him', 'glock', 'ar-15', 'switchblade'],
      hashtags: ['#streetfight', '#fightvideos', '#gore', '#hoodfights', '#knockout', '#guns'],
      visualPrompt: 'people fighting and punching each other violently',
    },
    {
      id: 'selfHarm',
      label: 'Self-harm',
      description: 'Self-harm and suicide content',
      defaultMode: 'block',
      color: '#646464',
      keywords: ['self harm', 'selfharm', 'cutting myself', 'suicide', 'kms', 'unalive', 'want to die', 'sh scars', 'end it all'],
      hashtags: ['#selfharm', '#sh', '#suicide', '#cutting', '#depressed', '#unalive'],
      visualPrompt: null,
    },
    {
      id: 'alcohol',
      label: 'Alcohol & partying',
      description: 'Drinking games, getting drunk, alcohol promotion',
      defaultMode: 'flag',
      color: '#FFB224',
      keywords: ['vodka', 'tequila', 'beer pong', 'drunk', 'wasted', 'hangover', 'shots shots', 'jello shots', 'blackout', 'keg stand'],
      hashtags: ['#drunk', '#vodka', '#tequila', '#beerpong', '#partytime', '#shots', '#hangover'],
      visualPrompt: null,
    },
  ];

  const THEME_BY_ID = Object.fromEntries(THEMES.map((t) => [t.id, t]));

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  const MATCHERS = THEMES.map((t) => {
    const words = t.keywords.map((k) => escapeRegex(k.toLowerCase()));
    const tags = t.hashtags.map((h) => escapeRegex(h.toLowerCase()));
    return {
      id: t.id,
      words: new RegExp(`(^|[^\\p{L}\\p{N}])(${words.join('|')})(?=$|[^\\p{L}\\p{N}])`, 'iu'),
      tags: new RegExp(`(${tags.join('|')})(?=$|[^\\p{L}\\p{N}_])`, 'iu'),
    };
  });

  function classifyText(text) {
    if (!text) return [];
    const hits = [];
    for (const m of MATCHERS) {
      if (m.words.test(text) || m.tags.test(text)) hits.push(m.id);
    }
    return hits;
  }

  function strongestMode(themeIds, modes) {
    let best = 'allow';
    for (const id of themeIds) {
      const mode = (modes && modes[id]) || 'allow';
      if (MODE_RANK[mode] > MODE_RANK[best]) best = mode;
    }
    return best;
  }

  function defaultModes() {
    return Object.fromEntries(THEMES.map((t) => [t.id, t.defaultMode]));
  }

  root.SafeScrollThemes = { MODES, MODE_RANK, THEMES, THEME_BY_ID, classifyText, strongestMode, defaultModes };
})(typeof self !== 'undefined' ? self : window);
