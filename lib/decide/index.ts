/**
 * System 1 (docs: the decide() layer; spec 7.0): the planner plans rarely; code and a fast decider settle routine
 * steps. Pure TypeScript with no Node-only imports, so the Mac app's web view and the Chrome extension can both use it.
 */
export { rank, clearWinner, type Ranked } from './rank';
export { rulesDecider } from './rules';
export { jevDecider } from './jev';
export { decisionsDecider } from './decisions';
export { TEMPLATES, THRESHOLDS, ask, type Evidence, type Decider, type Fetch, type PlanStep } from './types';
