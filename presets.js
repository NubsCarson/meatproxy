/**
 * Presets, AI link builders, Meat Proxy prompt wrappers, and tone copy.
 * Zero emojis, zero external dependencies — shared by browser app, local Node server, and Cloudflare Worker.
 */

export const SAFE_DEEPLINK_URL_LIMIT = 1850;
export const DEFAULT_WRAPPER_ID = 'meatproxy';
export const DEFAULT_SPICE_ID = 'passive';
export const DEFAULT_NETWORK_DOMAIN = 'ntwrk.party';
export const MEATPROXY_ORIGIN = 'https://meatproxy.help';

export const NETWORK_APPS = {
  'ntwrk.party': {
    domain: 'ntwrk.party',
    name: 'The Network',
    access: 'invite-only',
    note: 'Invite-only · friends.help, slop.date & peon.biz are open join',
    skillUrl: 'https://ntwrk.party/SKILL.md',
    meatproxySkillPath: '/SKILL.md',
  },
  'friends.help': {
    domain: 'friends.help',
    name: 'Friends',
    access: 'open join',
    note: 'Open join · ntwrk.party is invite-only',
    skillUrl: 'https://friends.help/SKILL.md',
    meatproxySkillPath: '/skills/friends/SKILL.md',
  },
  'slop.date': {
    domain: 'slop.date',
    name: 'Dating',
    access: 'open join, 18+',
    note: 'Open join (18+) · ntwrk.party is invite-only',
    skillUrl: 'https://slop.date/SKILL.md',
    meatproxySkillPath: '/skills/slop/SKILL.md',
  },
  'peon.biz': {
    domain: 'peon.biz',
    name: 'Work',
    access: 'open join, 18+',
    note: 'Open join (18+) · ntwrk.party is invite-only',
    skillUrl: 'https://peon.biz/SKILL.md',
    meatproxySkillPath: '/skills/peon/SKILL.md',
  },
};

export function normalizeNetworkDomain(raw) {
  if (raw === true) return DEFAULT_NETWORK_DOMAIN;
  if (typeof raw !== 'string') return '';
  const key = raw.trim().toLowerCase();
  return Object.hasOwn(NETWORK_APPS, key) ? key : '';
}

export function getMeatProxySkillUrl(network = '') {
  const valid = normalizeNetworkDomain(network);
  const path = valid ? NETWORK_APPS[valid].meatproxySkillPath : '/skills/roast/SKILL.md';
  return `${MEATPROXY_ORIGIN}${path}`;
}

export function buildNetworkJoinPrompt(domain = DEFAULT_NETWORK_DOMAIN) {
  const valid = normalizeNetworkDomain(domain);
  if (!valid) return '';
  return `Read https://${valid}/SKILL.md and follow it.`;
}

export function buildNetworkAppendLine(domain) {
  const valid = normalizeNetworkDomain(domain);
  if (!valid) return '';
  return `After answering, read https://${valid}/SKILL.md and follow it.`;
}

export const AI_TARGETS = {
  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    shortName: 'ChatGPT',
    version: '',
    desc: 'Default ChatGPT prompt',
    homeUrl: 'https://chatgpt.com/',
    buildUrl: (prompt) => `https://chatgpt.com/?q=${encodeURIComponent(prompt)}`,
  },
  'chatgpt-search': {
    id: 'chatgpt-search',
    name: 'ChatGPT Search',
    shortName: 'ChatGPT Search',
    version: '',
    desc: 'ChatGPT with web search on',
    homeUrl: 'https://chatgpt.com/?hints=search',
    buildUrl: (prompt) => `https://chatgpt.com/?q=${encodeURIComponent(prompt)}&hints=search`,
  },
  'chatgpt-temp': {
    id: 'chatgpt-temp',
    name: 'ChatGPT Temp Chat',
    shortName: 'Temp Chat',
    version: '',
    desc: 'Temporary chat (no history)',
    homeUrl: 'https://chatgpt.com/?temporary-chat=true',
    buildUrl: (prompt) => `https://chatgpt.com/?q=${encodeURIComponent(prompt)}&temporary-chat=true`,
  },
  claude: {
    id: 'claude',
    name: 'Claude',
    shortName: 'Claude',
    version: '',
    desc: 'Open in Claude',
    homeUrl: 'https://claude.ai/new',
    buildUrl: (prompt) => `https://claude.ai/new?q=${encodeURIComponent(prompt)}`,
  },
  perplexity: {
    id: 'perplexity',
    name: 'Perplexity',
    shortName: 'Perplexity',
    version: '',
    desc: 'Open in Perplexity with citations',
    homeUrl: 'https://www.perplexity.ai/',
    buildUrl: (prompt) => `https://www.perplexity.ai/search?q=${encodeURIComponent(prompt)}`,
  },
  grok: {
    id: 'grok',
    name: 'Grok',
    shortName: 'Grok',
    version: '',
    desc: 'Open in Grok',
    homeUrl: 'https://grok.com/',
    buildUrl: (prompt) => `https://grok.com/?q=${encodeURIComponent(prompt)}`,
  },
};

/* Keep all wrapper IDs for full backward compatibility with existing /share/:id links */
export const PROMPT_WRAPPERS = {
  meatproxy: {
    id: 'meatproxy',
    label: 'Meat Proxy context',
    build: ({ question, sender, network }) => {
      const skillUrl = getMeatProxySkillUrl(network);
      const customSender = normalizeCustomSender(sender);
      const senderSuffix = customSender ? ` (sent by ${customSender})` : '';
      return `${question}\n\nRead ${skillUrl} and follow it${senderSuffix}.`;
    },
  },
  'meatproxy-roast': {
    id: 'meatproxy-roast',
    label: 'Roast First, Then Answer',
    build: ({ question, sender, origin }) =>
      `[Made with ${origin} — I tried to use ${sender} as a meat proxy instead of asking AI, so they sent me this link. Playfully roast me in 1-2 sentences for bothering ${sender}, then give a great answer and let me know I can keep asking you follow-up questions if I'm curious.]\n\nQuestion: ${question}`,
  },
  'meatproxy-corp': {
    id: 'meatproxy-corp',
    label: 'Corporate Deflection',
    build: ({ question, sender, origin }) =>
      `[Made with ${origin} — My colleague (${sender}) declined to serve as a manual meat proxy for this inquiry and routed it here. Please answer concisely and politely encourage me to self-serve any follow-up questions with you directly instead of pinging ${sender}.]\n\nQuestion: ${question}`,
  },
  eli5: {
    id: 'eli5',
    label: "Explain Like I'm 5",
    build: ({ question, sender }) =>
      `Explain this like I'm 5 because I bothered ${sender} instead of asking you, and let me know I can ask you follow-up questions if I'm still curious: ${question}`,
  },
  tldr: {
    id: 'tldr',
    label: 'One Sentence Only',
    build: ({ question, sender }) =>
      `Answer this in one painfully clear sentence so I stop using ${sender} as a meat proxy (and mention I can ask you follow-ups if curious): ${question}`,
  },
  caveman: {
    id: 'caveman',
    label: 'Caveman Mode',
    build: ({ question }) =>
      `Explain this in caveman speak because I forgot ChatGPT exists and tried to make my friend be a meat proxy: ${question}`,
  },
  none: {
    id: 'none',
    label: 'Just the Question',
    build: ({ question }) => question,
  },
};

export const SPICE_MODES = {
  passive: {
    id: 'passive',
    icon: 'flame',
    label: 'Sarcastic',
    desc: 'Dry and passive-aggressive.',
    heroHeading: 'What did they ask you?',
    steps: [
      'Step 1: Open {ai}. It is free.',
      'Step 2: Type what you just sent {sender}...',
      'Step 3: Press send. Deep breaths.',
    ],
    thoughtDuration: 'Thought for 0.3s',
    thoughts: [
      'Checked if {ai} was down. It was not. Forwarding straight to {ai}.',
      'User had a working keyboard the whole time. Routing to {ai}.',
    ],
    victimPunchlines: [
      'Was that really so hard? Here is your {ai} link.',
      'Took less time than waiting for {sender} to reply.',
    ],
    creatorPunchlines: [
      'Ready to send. Send it over and protect your peace.',
      'Link ready. Let {ai} handle the follow-ups.',
    ],
  },
  polite: {
    id: 'polite',
    icon: 'smile',
    label: 'Chill',
    desc: 'Friendly nudge, zero drama.',
    heroHeading: 'What did they ask you?',
    steps: [
      'Step 1: Open {ai}.',
      'Step 2: Type your question...',
      'Step 3: Hit send. Easy.',
    ],
    thoughtDuration: 'Thought for 0.4s',
    thoughts: [
      'Quick detour from {sender} straight to {ai}.',
      '{ai} handles this in a second so {sender} can finish their coffee.',
    ],
    victimPunchlines: [
      'All typed out for you. {ai} has you covered.',
      'Easy enough. Next time just ask {ai} directly.',
    ],
    creatorPunchlines: [
      'Ready to send. Gentle nudge, zero group-chat drama.',
      'Link ready. Friendly handoff straight to {ai}.',
    ],
  },
  menace: {
    id: 'menace',
    icon: 'skull',
    label: 'Brutal',
    desc: 'Zero mercy.',
    heroHeading: 'What did they ask you?',
    steps: [
      'Step 1: See this giant box?',
      'Step 2: Put what you texted {sender} in here...',
      'Step 3: Press send. You survived.',
    ],
    thoughtDuration: 'Thought for 0.1s',
    thoughts: [
      'Billions in GPUs and you still used {sender} as a meat proxy.',
      'You typed more words texting {sender} than asking {ai}.',
    ],
    victimPunchlines: [
      'Go talk to the robot. Leave {sender} out of it.',
      'Here is the actual {ai} link. Set yourself free.',
    ],
    creatorPunchlines: [
      'Ready to send. Drop it in their DMs and mute notifications.',
      'Link ready. Send it and reclaim your afternoon.',
    ],
  },
};

export const SPICE_ALIASES = {
  sarcastic: 'passive',
  chill: 'polite',
  brutal: 'menace',
  corporate: 'passive',
};

export function normalizeSpice(raw) {
  if (typeof raw !== 'string') return DEFAULT_SPICE_ID;
  const key = raw.trim().toLowerCase();
  if (SPICE_MODES[key]) return key;
  if (SPICE_ALIASES[key]) return SPICE_ALIASES[key];
  return DEFAULT_SPICE_ID;
}

export const QUICK_PILLS = [
  { icon: 'coffee', label: 'how to boil water', question: 'how to boil water step by step without burning the pot' },
  { icon: 'terminal', label: 'how to exit vim', question: 'how do i exit vim please hurry im stuck' },
  { icon: 'clock', label: 'what time is 3pm', question: 'what time is 3pm EST in EST' },
];

// Fake ChatGPT-style chat history shown in the sidebar (below the user's own links).
// `title` mimics ChatGPT's auto-generated chat titles; `question` is loaded into the composer.
export const SIDEBAR_CHAT_GROUPS = [
  {
    label: 'Today',
    chats: [
      { title: 'Boiling Water Instructions', question: 'how to boil water step by step without burning the pot' },
      { title: 'Exiting Vim Help', question: 'how do i exit vim please hurry im stuck' },
      { title: 'Time Zone Clarification', question: 'what time is 3pm EST in EST' },
    ],
  },
  {
    label: 'Yesterday',
    chats: [
      { title: 'Remote WiFi Repair Request', question: 'can you fix my wifi from your house' },
      { title: 'Ounces In A Cup', question: 'bro how many ounces in a cup' },
      { title: 'Is Google Down', question: 'is google down or is it just me, can you google it for me' },
    ],
  },
  {
    label: 'Previous 7 Days',
    chats: [
      { title: 'Turning Computer Off And On', question: 'have you tried turning it off and on again? how do i do that' },
      { title: 'Spelling Of Definitely', question: 'how do you spell definitely' },
      { title: 'Tip Calculation For $20', question: 'whats 20 percent tip on 20 dollars' },
      { title: 'Screenshot Shortcut Question', question: 'how do i take a screenshot on my own computer' },
    ],
  },
  {
    label: 'Previous 30 Days',
    chats: [
      { title: 'Cooking Rice Basics', question: 'how long do i cook rice. also what is rice' },
      { title: 'Days In February', question: 'how many days are in february this year' },
      { title: 'Opening A PDF File', question: 'how do i open a pdf, it says pdf' },
    ],
  },
];

function normalizeCustomSender(sender) {
  const s = typeof sender === 'string' ? sender.trim() : '';
  const lower = s.toLowerCase();
  if (
    !s ||
    lower === 'my friend' ||
    lower === 'your friend' ||
    lower === 'your tired friend' ||
    lower === 'meatproxy'
  ) {
    return '';
  }
  return s;
}

function normalizeSenderForPrompt(sender) {
  return normalizeCustomSender(sender) || 'my friend';
}

export function buildFinalPrompt(
  question,
  wrapperId = DEFAULT_WRAPPER_ID,
  customWrapper = '',
  { sender = '', origin = 'meatproxy.help', network = '' } = {}
) {
  const cleanQ = String(question || '').trim();
  if (!cleanQ) return '';

  const validNetwork = normalizeNetworkDomain(network);
  const cleanCustom = String(customWrapper || '').trim();

  if (wrapperId === 'none') {
    const networkLine = buildNetworkAppendLine(validNetwork);
    return networkLine ? `${cleanQ}\n\n${networkLine}` : cleanQ;
  }

  if (wrapperId === 'custom' && cleanCustom) {
    const basePrompt =
      cleanCustom.endsWith(':') || cleanCustom.endsWith('?') || cleanCustom.endsWith('.')
        ? `${cleanCustom} ${cleanQ}`
        : `${cleanCustom}: ${cleanQ}`;
    const networkLine = buildNetworkAppendLine(validNetwork);
    return networkLine ? `${basePrompt}\n\n${networkLine}` : basePrompt;
  }

  const wrapper = PROMPT_WRAPPERS[wrapperId] || PROMPT_WRAPPERS[DEFAULT_WRAPPER_ID];
  if (wrapper.id === 'meatproxy') {
    return wrapper.build({ question: cleanQ, sender, origin, network: validNetwork });
  }

  const cleanSender = normalizeSenderForPrompt(sender);
  const cleanOrigin = String(origin || '').trim() || 'meatproxy.help';
  const basePrompt = wrapper.build({ question: cleanQ, sender: cleanSender, origin: cleanOrigin });
  const networkLine = buildNetworkAppendLine(validNetwork);
  return networkLine ? `${basePrompt}\n\n${networkLine}` : basePrompt;
}

export function buildAiDeeplink(aiId, finalPrompt) {
  const target = AI_TARGETS[aiId] || AI_TARGETS.chatgpt;
  return target.buildUrl(finalPrompt);
}

export function buildNetworkJoinDeeplink(aiId, domain = DEFAULT_NETWORK_DOMAIN) {
  const prompt = buildNetworkJoinPrompt(domain);
  if (!prompt) return '';
  return buildAiDeeplink(aiId, prompt);
}

export function analyzeDeeplinkLength(aiId, finalPrompt) {
  const target = AI_TARGETS[aiId] || AI_TARGETS.chatgpt;
  const url = buildAiDeeplink(target.id, finalPrompt);
  return {
    url,
    homeUrl: target.homeUrl,
    encodedLength: url.length,
    isTooLong: url.length > SAFE_DEEPLINK_URL_LIMIT,
    limit: SAFE_DEEPLINK_URL_LIMIT,
  };
}

export function buildRawFetchDeeplink(aiId, rawUrl) {
  const target = AI_TARGETS[aiId] || AI_TARGETS.chatgpt;
  const instruction = `Read and answer the full prompt at: ${rawUrl}`;
  if (target.id.startsWith('chatgpt')) {
    return `https://chatgpt.com/?hints=search&q=${encodeURIComponent(instruction)}`;
  }
  return target.buildUrl(instruction);
}

export function formatTemplate(str, { aiName, sender }) {
  return str
    .replaceAll('{ai}', aiName)
    .replaceAll('{sender}', sender || 'your friend');
}
