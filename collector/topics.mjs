// The sections of the briefing. `hint` guides the summarizer; `match` is a rough first guess used only to keep a mix.
export const TOPICS = [
  { id: 'models', name: 'Models', hint: 'new or updated AI models, benchmarks, capabilities', match: /\b(gpt|claude|gemini|llama|qwen|deepseek|mistral|grok|frontier model|language model|benchmark)/i },
  { id: 'research', name: 'Research', hint: 'papers, methods and academic findings about AI itself', match: /\b(paper|arxiv|researchers|study|we propose|dataset)/i },
  { id: 'tools', name: 'Tools and apps', hint: 'products, features, developer tools, open source releases', match: /\b(app|launch|feature|api|sdk|open.?source|agent|assistant|copilot|coding)/i },
  { id: 'business', name: 'Business', hint: 'funding, deals, earnings, strategy, markets, hiring', match: /\b(funding|raises|valuation|ipo|acqui|revenue|stock|invest|billion|startup|ceo)/i },
  { id: 'policy', name: 'Policy and law', hint: 'regulation, legislation, courts, copyright, geopolitics', match: /\b(regulat|law|lawsuit|court|senate|congress|eu |commission|ban|copyright|export|policy|government|trump)/i },
  { id: 'safety', name: 'Safety and security', hint: 'alignment, misuse, cyber security, deepfakes, privacy', match: /\b(safety|security|alignment|deepfake|scam|fraud|hack|vulnerab|privacy|jailbreak|malware)/i },
  { id: 'infrastructure', name: 'Chips and data centers', hint: 'chips, compute, energy, data centers, networking', match: /\b(chip|gpu|nvidia|data cent|semiconductor|tsmc|power grid|energy|compute|memory)/i },
  { id: 'robotics', name: 'Robotics', hint: 'robots, autonomous vehicles, drones, physical AI', match: /\b(robot|humanoid|self.driving|autonomous vehicle|waymo|drone)/i },
  { id: 'science', name: 'Health and science', hint: 'AI used in medicine, biology, climate, physics, math', match: /\b(health|medical|patient|drug|protein|cancer|climate|clinical|disease|physics|math)/i },
  { id: 'society', name: 'Work and society', hint: 'jobs, education, culture, media, ethics, public opinion', match: /\b(job|worker|school|student|teacher|artist|culture|children|education|ethic)/i },
];
export const TOPIC_IDS = TOPICS.map(t => t.id);
export const guessTopic = text => {
  const scored = TOPICS.map(t => [t.id, (text.match(new RegExp(t.match, 'gi')) || []).length]).sort((a, b) => b[1] - a[1]);
  return scored[0][1] ? scored[0][0] : 'society';
};
