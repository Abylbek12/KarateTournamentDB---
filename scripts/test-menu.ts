/**
 * Guard for the architecture rule «the side menu is a fixed skeleton» (owner, 12.12.2026).
 * The menu depends only on role and language: it is never replaced, hidden or extended by the open section,
 * the selected tournament or a workflow step. This test fails if that rule is broken in code.
 */
import { readFileSync } from 'node:fs';
import { buildMenuSections } from '../src/utils/menu';
import type { AccessRole } from '../src/utils/access';

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed++;
};

const ROLES: AccessRole[] = ['guest', 'admin', 'organizer', 'chief_referee', 'tatami_referee', 'scorekeeper', 'club_coach', 'athlete', 'medical_officer'] as AccessRole[];
const shape = (role: AccessRole, lang: 'ru' | 'ky' | 'en') =>
  buildMenuSections(role, lang).map((s) => `${s.key}:${s.items.map((i) => `${i.id}${i.locked ? '!' : ''}`).join(',')}`).join('|');

// 1. The menu is a pure function of role + language: no context parameter exists, and repeated calls give the same menu.
check('buildMenuSections takes only (role, language)', buildMenuSections.length === 2);
for (const role of ROLES) {
  check(`${role}: same menu on every call`, shape(role, 'ru') === shape(role, 'ru'));
  check(`${role}: same items in ru / ky / en`, shape(role, 'ru') === shape(role, 'ky') && shape(role, 'ru') === shape(role, 'en'));
}
check('admin menu has «Управление турниром» as a normal item', shape('admin', 'ru').includes('organizer:manage'));

// 2. Static guards: the Sidebar accepts only global props, and App passes nothing else.
const ALLOWED = ['activeTab', 'onTabChange', 'currentUserRole', 'isMobileOpen', 'onToggleMobile', 'language', 'onOpenPrivacyModal', 'onLockedTab'];
const sidebar = readFileSync(new URL('../src/components/Sidebar.tsx', import.meta.url), 'utf8');
const propsBlock = sidebar.match(/interface SidebarProps \{([\s\S]*?)\n\}/)?.[1] ?? '';
const declared = [...propsBlock.matchAll(/^\s*(\w+)\??:/gm)].map((m) => m[1]);
check(`SidebarProps has only global props (got: ${declared.join(', ')})`, declared.length > 0 && declared.every((p) => ALLOWED.includes(p)));
check('Sidebar does not import workflow steps', !/utils\/workflow|manageHash|WORKFLOW_STEPS/.test(sidebar));
check('Sidebar builds its items only through buildMenuSections', /buildMenuSections\(role, language\)/.test(sidebar) && !/rawSections:\s*NavSection\[\]\s*=\s*\[/.test(sidebar));

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const call = app.match(/<Sidebar\b([\s\S]*?)\/>/)?.[1] ?? '';
const passed = [...call.matchAll(/^\s*(\w+)=/gm)].map((m) => m[1]);
check(`App passes only global props to Sidebar (got: ${passed.join(', ')})`, passed.length > 0 && passed.every((p) => ALLOWED.includes(p)));
check('App renders exactly one Sidebar', (app.match(/<Sidebar\b/g) || []).length === 1);

if (failed) {
  console.error(`menu: ${failed} check(s) failed`);
  process.exit(1);
}
console.log('menu: the side menu is a fixed skeleton — all checks passed');
