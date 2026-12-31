// «Ще › Про гру» (plan M4.5 UI-11, SPEC §10.5, Q20): the author (the owner's own line), the build version, the
// libraries the game ships with and their licences, the font under the OFL, the public-domain references — a document,
// so on a page (`doc`) under the page's head, top-anchored, ending after its last line. A lazy page
// of the «Ще» menu. `CREDITS` mirrors `package.json` (dependencies) and `THIRD_PARTY.md` — a unit test holds it to
// both. Names, holders and licence names are proper names: not translated.
import '../../i18n/areas/about.ts';
import { useText } from '../hooks/useText.ts';
import styles from './AboutPage.module.css';
import { Surface } from './Surface.tsx';
import { SectionHeading } from './Rushnyk.tsx';

interface Credit {
  /** The library as its project names itself. */
  readonly name: string;
  /** Its npm package in `package.json` dependencies, or null for code copied in (listed in THIRD_PARTY.md). */
  readonly pkg: string | null;
  /** The copyright holder from its LICENSE. */
  readonly holder: string;
  readonly license: string;
  /** What of it is in the game, when it is not the whole package (i18n key). */
  readonly noteKey?: string;
}

/** Every runtime dependency and the code copied in. */
export const CREDITS: readonly Credit[] = [
  { name: 'React', pkg: 'react', holder: 'Meta Platforms, Inc. and affiliates', license: 'MIT' },
  { name: 'React DOM', pkg: 'react-dom', holder: 'Meta Platforms, Inc. and affiliates', license: 'MIT' },
  { name: 'PixiJS', pkg: 'pixi.js', holder: 'Mathew Groves, Chad Engler', license: 'MIT' },
  { name: 'break_eternity.js', pkg: 'break_eternity.js', holder: 'Timothy Stiles', license: 'MIT' },
  { name: 'Capacitor', pkg: '@capacitor/core', holder: 'Drifty Co.', license: 'MIT' },
  { name: 'Capacitor Android', pkg: '@capacitor/android', holder: 'Drifty Co.', license: 'MIT' },
  {
    name: 'Capacitor Local Notifications',
    pkg: '@capacitor/local-notifications',
    holder: 'Ionic',
    license: 'MIT',
  },
  { name: 'Capacitor App', pkg: '@capacitor/app', holder: 'Ionic', license: 'MIT' },
  { name: 'Capacitor Filesystem', pkg: '@capacitor/filesystem', holder: 'Ionic', license: 'MIT' },
  {
    name: 'Capacitor Preferences',
    pkg: '@capacitor/preferences',
    holder: 'Ionic',
    license: 'MIT',
  },
  { name: 'Capacitor Share', pkg: '@capacitor/share', holder: 'Ionic', license: 'MIT' },
  { name: 'Capacitor AdMob', pkg: '@capacitor-community/admob', holder: 'Capacitor Community', license: 'MIT' },
  {
    name: 'In-App Purchases (cdv-purchase)',
    pkg: 'capacitor-plugin-cdv-purchase',
    holder: 'Jean-Christophe Hoelt',
    license: 'MIT',
  },
  {
    name: 'pixi-filters',
    pkg: null,
    holder: 'the pixi-filters contributors',
    license: 'MIT',
    noteKey: 'about.libs.shader',
  },
];

export function AboutPage() {
  const { t } = useText();
  return (
    <div className={styles.page}>
      <section className={styles.about} aria-label={t('ui.more.about')} data-page="about">
        <Surface kind="doc" />
        <div className={styles.block}>
          <p className={styles.name}>{t('about.game')}</p>
          <p className={styles.name}>{t('about.author')}</p>
          <p className={styles.soft} data-version="">
            {t('about.version', { version: __CK_VERSION__ })}
          </p>
          <p className={styles.soft}>{t('about.made')}</p>
        </div>
        <div className={styles.block}>
          <SectionHeading className={styles.title} first>
            {t('about.libs')}
          </SectionHeading>
          <ul className={styles.list}>
            {CREDITS.map((c) => (
              <li key={c.name}>
                <p className={styles.name}>{c.name}</p>
                {c.noteKey !== undefined && <p className={styles.soft}>{t(c.noteKey)}</p>}
                <p className={styles.soft}>{t('about.license', { holder: c.holder, license: c.license })}</p>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.block}>
          <SectionHeading className={styles.title}>{t('about.font')}</SectionHeading>
          <p className={styles.name}>Rubik</p>
          <p className={styles.soft}>
            {t('about.license', { holder: 'The Rubik Project Authors', license: 'SIL OFL 1.1' })}
          </p>
        </div>
        <div className={styles.block}>
          <SectionHeading className={styles.title}>{t('about.refs')}</SectionHeading>
          <p className={styles.soft}>{t('about.refs.text')}</p>
        </div>
      </section>
    </div>
  );
}
