/** Which tool layer a tool belongs to, for the step log tag. Shared by server and UI. */
export function layerOf(tool: string): 'shell' | 'browser' | 'screen' | 'other' {
  if (/run_command|execute_command|process/.test(tool)) return 'shell';
  if (tool.startsWith('browser_')) return 'browser';
  if (tool.includes('computer_')) return 'screen';
  return 'other';
}
