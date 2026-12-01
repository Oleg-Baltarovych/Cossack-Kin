// «Ще › Про гру» (plan M4.5 UI-11, SPEC §10.5, Q20): the author (the owner's own line), the build version, the
// libraries the game ships with and their licences, the font under the OFL, the public-domain references. A lazy page
// of the «Ще» menu. The lists mirror `package.json` (dependencies), `THIRD_PARTY.md` and `docs/art/LICENSES.md` — a
// unit test holds the libraries to `package.json`. Names, holders and licence names are proper names: not translated.
import { useText } from '../hooks/useText.ts';
import styles from './AboutPage.module.css';

interface Credit {
  /** The library as its project names itself. */
  readonly name: string;
  /** The copyright holder from its LICENSE. */
  readonly holder: string;
  readonly license: string;
  /** What of it is in the game, when it is not the whole package (i18n key). */
  readonly noteKey?: string;
}

/** Every runtime dependency (`package.json` dependencies) and the code copied in (`THIRD_PARTY.md`). */
export const CREDITS: readonly Credit[] = [
  { name: 'React', holder: 'Meta Platforms, Inc. and affiliates', license: 'MIT' },
  { name: 'React DOM', holder: 'Meta Platforms, Inc. and affiliates', license: 'MIT' },
  { name: 'PixiJS', holder: 'Mathew Groves, Chad Engler', license: 'MIT' },
  { name: 'break_eternity.js', holder: 'Timothy Stiles', license: 'MIT' },
  { name: 'pixi-filters', holder: 'the pixi-filters contributors', license: 'MIT', noteKey: 'about.libs.shader' },
];

/** The npm package each credit stands for (none: code copied in, listed in THIRD_PARTY.md). */
export const CREDIT_PACKAGES: Readonly<Record<string, string | null>> = {
  React: 'react',
  'React DOM': 'react-dom',
  PixiJS: 'pixi.js',
  'break_eternity.js': 'break_eternity.js',
  'pixi-filters': null,
};

export function AboutPage() {
  const { t } = useText();
  return (
    <section className={styles.about} aria-label={t('ui.more.about')} data-page="about">
      <div className={styles.block}>
        <p className={styles.game}>{t('about.game')}</p>
        <p>{t('about.author')}</p>
        <p className={styles.quiet}>{t('about.version', { version: __CK_VERSION__ })}</p>
        <p className={styles.quiet}>{t('about.made')}</p>
      </div>
      <div className={styles.block}>
        <h3 className={styles.title}>{t('about.libs')}</h3>
        <ul className={styles.list}>
          {CREDITS.map((c) => (
            <li key={c.name}>
              <p className={styles.name}>{c.name}</p>
              {c.noteKey !== undefined && <p className={styles.quiet}>{t(c.noteKey)}</p>}
              <p className={styles.quiet}>{t('about.license', { holder: c.holder, license: c.license })}</p>
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.block}>
        <h3 className={styles.title}>{t('about.font')}</h3>
        <p className={styles.name}>Press Start 2P</p>
        <p className={styles.quiet}>{t('about.license', { holder: 'Cody Boisclair', license: 'SIL OFL 1.1' })}</p>
      </div>
      <div className={styles.block}>
        <h3 className={styles.title}>{t('about.refs')}</h3>
        <p className={styles.quiet}>{t('about.refs.text')}</p>
      </div>
    </section>
  );
}
