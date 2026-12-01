/** How much the agent involves the user. Pure: shared by server and browser. */
export type Autonomy = 'blocked' | 'irreversible' | 'often';

export const AUTONOMY: { value: Autonomy; label: string; hint: string }[] = [
  { value: 'blocked', label: 'Only when truly blocked', hint: '2FA codes, CAPTCHAs, information only you have. It decides everything else.' },
  { value: 'irreversible', label: 'Also before irreversible actions', hint: 'Sending, paying, deleting, posting.' },
  { value: 'often', label: 'Check in often', hint: 'Confirms its plan and each milestone.' },
];

export const isAutonomy = (v: unknown): v is Autonomy => v === 'blocked' || v === 'irreversible' || v === 'often';

/** The part of the system prompt that says when to use ask_user. */
export const AUTONOMY_PROMPT: Record<Autonomy, string> = {
  blocked: `## When to involve the user
Work autonomously. Decide everything you can yourself, including irreversible actions the task calls for; note important decisions in the notebook.
Use ask_user only when you are truly blocked: a 2FA code or CAPTCHA, a password that is not in the vault, information only the user has, or a choice the task leaves completely open with real consequences. Offer choices when the answer is one of a few options. If the user answers "Decide yourself", choose the most sensible option and continue.`,
  irreversible: `## When to involve the user
Work autonomously, but use ask_user before anything irreversible or outward-facing that the task did not explicitly approve: sending messages or emails, paying, deleting, posting, submitting forms to other people. Also ask when you are truly blocked (2FA codes, CAPTCHAs, missing passwords, information only the user has). Offer choices when you can.`,
  often: `## When to involve the user
Check in with ask_user: confirm your plan before you start, report at each milestone and ask how to proceed, and ask before anything irreversible or outward-facing. Offer choices when you can.`,
};

/** An integration tool without an explicit setting: tools that change things ask first, unless the session is fully autonomous. */
export const defaultApproval = (write: boolean, autonomy: Autonomy): 'ask' | 'auto' => (write && autonomy !== 'blocked' ? 'ask' : 'auto');
