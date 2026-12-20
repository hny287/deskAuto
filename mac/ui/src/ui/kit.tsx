/** Small shared pieces for the windows: keycaps, toggles, segmented controls, rows, and Tauri helpers. */
import type { ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { call } from './errors';

export const Keys = ({ k }: { k: string }) => <>{k.split(' ').map((x, i) => <kbd key={i}>{x}</kbd>)}</>;

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button role="switch" aria-checked={on} aria-label={label} className={`toggle${on ? ' on' : ''}`} onClick={() => onChange(!on)} />;
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, t]) => <button key={v} role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{t}</button>)}
    </div>
  );
}

export const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="row"><span className="lbl">{label}</span>{children}</div>
);

export const setting = <T,>(k: string) => invoke<T | null>('setting_get', { k });
export const setSetting = (k: string, v: unknown) => call('setting_set', { k, v });
