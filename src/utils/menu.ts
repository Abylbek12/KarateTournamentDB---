/**
 * The global side menu — a fixed skeleton of the site.
 *
 * ARCHITECTURE RULE (owner, 12.12.2026): the side menu depends ONLY on the signed-in role and the interface language.
 * It never changes with the open section, the selected tournament or a workflow step: nothing is replaced, hidden
 * or added from the current screen (the «Управление турниром» stages live in the page header, TournamentWorkflow.tsx).
 * `buildMenuSections` therefore takes no context at all, and `scripts/test-menu.ts` fails the build if the Sidebar
 * gets context props again.
 */
import type React from 'react';
import {
  Tv,
  Wifi,
  Users,
  ShieldCheck,
  CreditCard,
  Video,
  HelpCircle,
  Target,
  LayoutGrid,
  Info,
  Trophy,
  UserCircle2,
  ClipboardList,
  Scale,
  QrCode,
  Workflow
} from 'lucide-react';
import { canAccess, type AccessRole } from './access';
import type { Language } from './translations';

export type NavTabId =
  | 'tournaments'
  | 'tournament_details'
  | 'studios'
  | 'virtual_studios'
  | 'rankings'
  | 'about'
  | 'help'
  | 'coach'
  | 'athletes'
  | 'acquiring'
  | 'scoreboard'
  | 'referee_vr'
  | 'doctor'
  | 'protocols'
  | 'exports'
  | 'bracket'
  | 'schedule'
  | 'lan'
  | 'participants'
  | 'admin'
  | 'registration'
  | 'screens'
  | 'event_setup'
  | 'plan'
  | 'manage';

export interface NavItem {
  id: NavTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  /** Shown, but closed for this role: a tap only explains why. */
  locked?: boolean;
}

export interface NavSection {
  key: string;
  title?: string;
  items: NavItem[];
}


/** The whole menu for a role: sections and items, already filtered by access. Same input → same menu, on every screen. */
export function buildMenuSections(role: AccessRole, language: Language): NavSection[] {
  const tr = (ru: string, ky: string, en: string) => (language === 'ky' ? ky : language === 'en' ? en : ru);
  const isAdmin = role === 'admin';
  // Organizer: runs their own tournaments (invited by the site owner)
  const isOrganizer = role === 'organizer';
  const isSignedIn = role !== 'guest';
  // Coaches and athletes see the organizer menu too (so they know what the site can do), but it stays closed for them.
  const seesLockedOrganizer = role === 'club_coach' || role === 'athlete';

  const rawSections: NavSection[] = [
    {
      key: 'public',
      items: [
        { id: 'tournaments' as NavTabId, label: tr('Турниры', 'Мелдештер', 'Tournaments'), icon: LayoutGrid },
        { id: 'virtual_studios' as NavTabId, label: tr('Идут бои', 'Беттештер жүрүүдө', 'Live now'), icon: Video, badge: 'LIVE' },
        { id: 'rankings' as NavTabId, label: tr('Рейтинги', 'Рейтингдер', 'Rankings'), icon: Trophy },
        { id: 'studios' as NavTabId, label: tr('Клубы', 'Клубдар', 'Clubs'), icon: Target }
      ]
    },
    {
      key: 'member',
      title: tr('Мой кабинет', 'Менин кабинетим', 'My account'),
      items:
        isSignedIn && !isAdmin && !isOrganizer
          ? [
              { id: 'admin' as NavTabId, label: tr('Личный кабинет', 'Жеке кабинет', 'My account'), icon: UserCircle2 },
              { id: 'athletes' as NavTabId, label: tr('Мои спортсмены', 'Менин спортчуларым', 'My athletes'), icon: Users },
              { id: 'registration' as NavTabId, label: tr('Подать заявку', 'Табыштама берүү', 'Enter a tournament'), icon: ClipboardList },
              { id: 'acquiring' as NavTabId, label: tr('Мои заявки и оплата', 'Өтүнмөлөрүм жана төлөм', 'My entries & fees'), icon: CreditCard }
            ]
          : []
    },
    {
      key: 'officials',
      title: tr('Судейство', 'Калыстык', 'Officiating'),
      // The organizer runs everything from «Управление турниром» (stages 1–6), so these are for referees, secretaries and doctors
      items: isAdmin || isOrganizer
        ? []
        : [
            { id: 'manage' as NavTabId, label: tr('Управление турниром', 'Мелдешти башкаруу', 'Run the tournament'), icon: Workflow },
            { id: 'scoreboard' as NavTabId, label: tr('Татами: бои и пульты', 'Татами: беттештер', 'Tatami: bouts & consoles'), icon: Tv },
            { id: 'participants' as NavTabId, label: tr('Взвешивание и допуск', 'Таразалоо жана уруксат', 'Weigh-in & clearance'), icon: Scale }
          ]
    },
    {
      key: 'organizer',
      title: tr('Организатор', 'Уюштуруучу', 'Organizer'),
      items: seesLockedOrganizer
        ? // Coaches and athletes: one locked line instead of the whole organizer list (keeps the menu short)
          [
            {
              id: 'admin' as NavTabId,
              label: tr('Для организаторов', 'Уюштуруучулар үчүн', 'For organizers'),
              icon: ShieldCheck,
              locked: true
            }
          ]
        : isAdmin
          ? [
              // One entry point for running a tournament; the stages (categories, weigh-in, draw, bouts, documents) live inside it
              { id: 'manage' as NavTabId, label: tr('Управление турниром', 'Мелдешти башкаруу', 'Run the tournament'), icon: Workflow },
              { id: 'admin' as NavTabId, label: tr('Турниры и пользователи', 'Мелдештер жана колдонуучулар', 'Events & users'), icon: ShieldCheck },
              { id: 'athletes' as NavTabId, label: tr('Мои спортсмены', 'Менин спортчуларым', 'My athletes'), icon: Users },
              { id: 'acquiring' as NavTabId, label: tr('Оплата взносов', 'Төгүмдөрдү төлөө', 'Fee payments'), icon: CreditCard },
              { id: 'screens' as NavTabId, label: tr('Экраны и QR-коды', 'Экрандар жана QR', 'Screens & QR'), icon: QrCode },
              { id: 'lan' as NavTabId, label: tr('Работа без интернета', 'Интернетсиз режим', 'Offline (LAN)'), icon: Wifi }
            ]
          : isOrganizer
            ? [
                { id: 'manage' as NavTabId, label: tr('Управление турниром', 'Мелдешти башкаруу', 'Run the tournament'), icon: Workflow },
                { id: 'admin' as NavTabId, label: tr('Мои турниры', 'Менин мелдештерим', 'My tournaments'), icon: ShieldCheck },
                { id: 'athletes' as NavTabId, label: tr('Мои спортсмены', 'Менин спортчуларым', 'My athletes'), icon: Users }
              ]
            : []
    },
    {
      key: 'help',
      title: tr('Помощь', 'Жардам', 'Help'),
      items: [
        { id: 'help' as NavTabId, label: tr('Инструкция', 'Нускама', 'How it works'), icon: HelpCircle },
        { id: 'about' as NavTabId, label: tr('О платформе', 'Платформа жөнүндө', 'About'), icon: Info }
      ]
    }
  ];
  return rawSections
    .map((s) => ({ ...s, items: s.items.filter((i) => i.locked || canAccess(i.id, role)) }))
    .filter((s) => s.items.length > 0);
}
