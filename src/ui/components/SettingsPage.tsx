// «Ще › Налаштування» (plan M4.5 UI-12, SPEC §10.5 / §6.8, Q1/Q2/Q9/Q10/Q11): a lazy page of the «Ще» menu; the HUD's
// gear leads here (its region takes the focus, `data-target`). The game's own settings — language and number format —
// are `GameState.settings` (actions); the device's — the look, less motion, larger text, vibration, volumes — are `ck.prefs`
// (ADR 016, `ui/prefs.ts`) and take effect live. Then the offline limit (a tap opens its sources, M4-14), «Покупки»,
// «Конфіденційність» (the privacy policy, ad privacy — M8-17b), then the save's export / import and the reset last
// (SaveTransfer). The page's strings ship in this chunk (`addStrings`), not at start.
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import { PRIVACY_POLICY_URL } from '../../content/links.ts';
import { modifierBreakdown } from '../../core/sources-selectors.ts';
import { LANGS, NUMBER_FORMATS, type GameState, type Lang } from '../../core/state.ts';
import { addStrings, langLoaded, loadLang } from '../../i18n/index.ts';
import enPage from '../../i18n/locales/settings.en.json';
import ukPage from '../../i18n/locales/settings.uk.json';
import { canVibrate } from '../../platform/haptics.ts';
import type { NotificationPermission } from '../../platform/notifications.ts';
import type { LookChoice, MotionChoice } from '../../platform/prefs.ts';
import type { CheckResult } from '../../platform/store.ts';
import { askNotify, NOTIFY_RULES, type NotifyHost } from '../askNotify.ts';
import { AdsContext } from '../adsHost.ts';
import { useAct, useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import { appPrefs, usePrefs } from '../prefs.ts';
import { useOpenSources } from '../sources.ts';
import { useTransferHost } from '../transferHost.ts';
import { SaveTransfer } from './SaveTransfer.tsx';
import styles from './SettingsPage.module.css';
import { SectionHeading } from './Rushnyk.tsx';

addStrings({ uk: ukPage, en: enPage });

const MOTIONS: readonly MotionChoice[] = ['system', 'less', 'full'];
const LOOKS: readonly LookChoice[] = ['dark', 'light', 'auto'];
const VOLUME_MAX = 10;

/** The offline limit the game uses now (seconds), from the breakdown's own fold. */
const selectOfflineCap = (s: GameState): number => modifierBreakdown(s, 'offlineCapSec').value;
const selectFormat = (s: GameState) => s.settings.numberFormat;

/** «Поки тебе немає»: the offline limit, a tap opens its sources (M4-14, SPEC §3.5 «Подача»). */
function OfflineLimit() {
  const { t, dur } = useText();
  const open = useOpenSources();
  const cap = useGame(selectOfflineCap);
  const what = t('ui.sources.field.offlineCapSec');
  return (
    <div className={styles.block} role="group" aria-label={t('ui.offline.title')}>
      <SectionHeading className={styles.title}>{t('ui.offline.title')}</SectionHeading>
      <p className={styles.fact}>
        <span>{what}</span>
        <button
          type="button"
          className={styles.value}
          data-chip=""
          aria-label={t('ui.sources.label', { what, value: dur(cap) })}
          onClick={() => {
            open('offlineCapSec');
          }}
        >
          {dur(cap)}
        </button>
      </p>
    </div>
  );
}

/**
 * «Покупки» (M8-11, SPEC §4.4): «Відновити покупки» runs Play's check again — «Без реклами» and the starter set come
 * back, pysanky never do. Saving off → nothing to restore into (the reason, as for import). The web build has no Play:
 * no block at all (M8-12; the shop says where purchases are).
 */
function RestorePurchases() {
  const { t } = useText();
  const host = useTransferHost();
  const head = useId();
  const [busy, setBusy] = useState(false);
  // A tap while it runs does nothing (the ref: two taps in one frame see the same `busy`).
  const running = useRef(false);
  const [result, setResult] = useState<CheckResult | 'failed' | null>(null);
  if (host?.play !== true) return null;
  const restore = (): void => {
    if (running.current) return;
    const purchases = host.purchases;
    if (!purchases) {
      setResult('none');
      return;
    }
    running.current = true;
    setBusy(true);
    setResult(null);
    purchases()
      .then((p) => p.reconcile())
      .then(setResult, () => {
        setResult('failed');
      })
      .finally(() => {
        running.current = false;
        setBusy(false);
      });
  };
  return (
    <div className={styles.block} role="group" aria-labelledby={head}>
      <SectionHeading id={head} className={styles.title}>
        {t('ui.settings.purchases')}
      </SectionHeading>
      <p className={styles.note}>{t('ui.settings.purchases.desc')}</p>
      <div className={styles.actions}>
        {/* `aria-disabled`, not `disabled`, while it runs: the focus stays on the button (ui review M8-17b). */}
        <button type="button" className={styles.action} aria-disabled={busy || undefined} onClick={restore}>
          {t('ui.settings.restore')}
        </button>
      </div>
      <p className={styles.status} role="status">
        {result === null ? null : t(`ui.settings.restore.${result}`)}
      </p>
    </div>
  );
}

/**
 * «Конфіденційність» (M8-17b; SPEC §4.3, ADR 021, plan M8 AC 2; Play User Data policy). The privacy policy: a plain link
 * to the hosted page (`content/links.ts`), a new tab on the web; in the Android shell Capacitor hands any address off
 * its own origin to the system browser (`Bridge.launchIntent`, no `allowNavigation`) — the app never leaves its bundle,
 * and the CSP has nothing to allow for a navigation. «Конфіденційність реклами» opens UMP's privacy options form and
 * shows ONLY while UMP says the entry is required (`privacyOptionsRequired`; Google: «If a privacy entry point is not
 * required, configure your UI element to be not visible») — so never on the web (the mock says no), never before the
 * adapter asked UMP (not in S1, never for «Без реклами», ADR 021): this page itself calls no consent API to find out.
 */
function Privacy() {
  const { t } = useText();
  const ads = useContext(AdsContext);
  const head = useId();
  const policyNote = useId();
  const adNote = useId();
  const subscribe = useCallback((l: () => void) => (ads === null ? () => undefined : ads.subscribe(l)), [ads]);
  const required = useSyncExternalStore(subscribe, () => ads?.privacyOptionsRequired() === true);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [failed, setFailed] = useState(false);
  const open = (): void => {
    if (ads === null || running.current) return;
    running.current = true;
    setBusy(true);
    setFailed(false);
    ads
      .showPrivacyOptions()
      .catch((error: unknown) => {
        if (__CK_DEBUG__) console.warn('ad privacy options failed', error);
        setFailed(true);
      })
      .finally(() => {
        running.current = false;
        setBusy(false);
      });
  };
  return (
    <div className={styles.block} role="group" aria-labelledby={head}>
      <SectionHeading id={head} className={styles.title}>
        {t('ui.settings.privacy')}
      </SectionHeading>
      <div className={styles.actions}>
        <a
          className={styles.action}
          href={PRIVACY_POLICY_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-describedby={policyNote}
        >
          {t('ui.settings.policy')}
        </a>
      </div>
      <p id={policyNote} className={styles.note}>
        {t('ui.settings.policy.desc')}
      </p>
      {required && (
        <>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.action}
              aria-disabled={busy || undefined}
              aria-describedby={adNote}
              onClick={open}
            >
              {t('ui.settings.adPrivacy')}
            </button>
          </div>
          <p id={adNote} className={styles.note}>
            {t('ui.settings.adPrivacy.desc')}
          </p>
        </>
      )}
      <p className={styles.status} role="status">
        {failed ? t('ui.settings.adPrivacy.failed') : null}
      </p>
    </div>
  );
}

/**
 * One of a few (`radiogroup`, ui review UI-12/UI-17): the language, the number format, «Менше руху» — every mutually
 * exclusive choice of the page. One radio in the tab order (the chosen); the arrows move and choose, as native radios
 * do. `langOf`: an option written in its own language (the language names).
 */
function Radios<T extends string>({
  labelledBy,
  describedBy,
  options,
  chosen,
  name,
  langOf,
  onChoose,
}: {
  labelledBy: string;
  describedBy?: string | undefined;
  options: readonly T[];
  chosen: T;
  name: (option: T) => string;
  langOf?: ((option: T) => string) | undefined;
  onChoose: (option: T) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (from: number, by: number): void => {
    const i = (from + by + options.length) % options.length;
    const next = options[i];
    if (next === undefined) return;
    onChoose(next);
    refs.current[i]?.focus();
  };
  return (
    <div
      className={styles.modes}
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onKeyDown={(e) => {
        const at = options.indexOf(chosen);
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') move(at, 1);
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') move(at, -1);
        else return;
        e.preventDefault();
      }}
    >
      {options.map((o, i) => (
        <button
          key={o}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          className={styles.mode}
          lang={langOf?.(o)}
          aria-checked={o === chosen}
          tabIndex={o === chosen ? 0 : -1}
          onClick={() => {
            onChoose(o);
          }}
        >
          {name(o)}
        </button>
      ))}
    </div>
  );
}

/** A labelled on/off switch (`role=switch`); its state is a word too, never colour alone. */
function Switch({
  label,
  on,
  onChange,
  disabled = false,
  note,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  note?: string | undefined;
}) {
  const { t } = useText();
  const labelId = useId();
  const noteId = useId();
  return (
    <>
      <div className={styles.row}>
        <span id={labelId}>{label}</span>
        <button
          type="button"
          role="switch"
          className={styles.switch}
          aria-checked={on}
          aria-labelledby={labelId}
          aria-describedby={note ? noteId : undefined}
          disabled={disabled}
          onClick={() => {
            onChange(!on);
          }}
        >
          {t(on ? 'ui.settings.on' : 'ui.settings.off')}
        </button>
      </div>
      {note && (
        <p id={noteId} className={styles.note}>
          {note}
        </p>
      )}
    </>
  );
}

/**
 * «Сповіщення» (M6-12, SPEC §3.9, ADR 027): the player's word (`ck.prefs`) and the system's together — off here while the
 * phone refuses, and a line says where to allow it (it is read again when the page comes back from there). Switching on
 * asks the system. Not on the web: nothing could come (`TransferHost.notify`).
 */
function Notify({ notifier }: { notifier: NotifyHost }) {
  const { t } = useText();
  const { notify } = usePrefs();
  const [system, setSystem] = useState<NotificationPermission | 'failed' | null>(null);
  const running = useRef(false);
  // The last question's answer is the one shown: a read still on its way never covers what the press brought.
  const latest = useRef(0);
  const follow = useCallback(async (answer: Promise<NotificationPermission>): Promise<void> => {
    const turn = ++latest.current;
    const next = await answer.catch((error: unknown) => {
      console.warn('notifications: no answer from the system', error);
      return 'failed' as const;
    });
    if (turn === latest.current) setSystem(next);
  }, []);
  useEffect(() => {
    const read = (): void => {
      if (document.visibilityState === 'visible') void follow(notifier.then((n) => n.service.permission()));
    };
    read();
    document.addEventListener('visibilitychange', read);
    return () => {
      document.removeEventListener('visibilitychange', read);
    };
  }, [notifier, follow]);
  return (
    <>
      <Switch
        label={t('ui.settings.notify')}
        on={notify === 'on' && (system === null || system === 'granted')}
        note={t('ui.settings.notify.desc', NOTIFY_RULES)}
        onChange={(on) => {
          if (!on) {
            appPrefs().set({ notify: 'off' });
            return;
          }
          if (running.current) return;
          running.current = true;
          void follow(askNotify(notifier)).finally(() => {
            running.current = false;
          });
        }}
      />
      <p className={styles.status} role="status">
        {system === 'denied' || system === 'failed' ? t(`ui.settings.notify.${system}`) : null}
      </p>
    </>
  );
}

/** A volume 0…10 (`input[type=range]`, its name, «7 з 10» as its value text, the sound note as its description). */
function Volume({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const { t } = useText();
  const id = useId();
  const text = t('ui.settings.volume', { value });
  return (
    <div className={styles.volume}>
      <label htmlFor={id}>{label}</label>
      <span className={styles.volumeValue} aria-hidden="true">
        {value}
      </span>
      <input
        id={id}
        className={styles.range}
        type="range"
        min={0}
        max={VOLUME_MAX}
        step={1}
        value={value}
        aria-valuetext={text}
        // A custom property for the track's filled part (CSSOM style: allowed by the CSP).
        style={{ '--fill': `${String((value / VOLUME_MAX) * 100)}%` } as CSSProperties}
        onChange={(e) => {
          onChange(Number(e.target.value));
        }}
      />
    </div>
  );
}

export function SettingsPage() {
  const { t, lang } = useText();
  const act = useAct();
  const format = useGame(selectFormat);
  const prefs = usePrefs();
  const store = appPrefs();
  const langHead = useId();
  const formatHead = useId();
  const lookHead = useId();
  const lookNote = useId();
  const motionLabel = useId();
  const motionNote = useId();
  const soundHead = useId();
  const vibrates = canVibrate();
  const notify = useTransferHost()?.notify;
  // A language is set only once its table is here (en is its own chunk): never a half-translated frame. While it
  // loads the last tap wins; if it fails the language stays as it is, a line says so (a stale deploy also reloads once,
  // platform/chunkReload.ts) and the next tap tries again. A table that arrives after the page unmounted still sets
  // the language: the player asked for it (the store outlives the component; the status update is then a no-op).
  const chosen = useRef<Lang>(lang);
  const [failed, setFailed] = useState(false);
  const choose = (l: Lang): void => {
    chosen.current = l;
    setFailed(false);
    if (langLoaded(l)) {
      act({ type: 'setSettings', lang: l });
      return;
    }
    loadLang(l).then(
      () => {
        if (chosen.current === l) act({ type: 'setSettings', lang: l });
      },
      (error: unknown) => {
        console.warn('language %s failed to load', l, error);
        if (chosen.current === l) setFailed(true);
      },
    );
  };
  return (
    <section
      className={styles.settings}
      data-target="settings"
      data-page="settings"
      tabIndex={-1}
      aria-label={t('ui.settings.title')}
    >
      <SectionHeading id={langHead} className={styles.title} first>
        {t('ui.settings.lang')}
      </SectionHeading>
      <Radios
        labelledBy={langHead}
        options={LANGS}
        chosen={lang}
        name={(l) => t(`lang.${l}`)}
        langOf={(l) => l}
        onChoose={choose}
      />
      <p className={styles.langStatus} role="status">
        {failed ? t('ui.settings.langFailed') : null}
      </p>

      <div className={styles.block}>
        <SectionHeading id={lookHead} className={styles.title}>
          {t('ui.settings.look')}
        </SectionHeading>
        <Radios
          labelledBy={lookHead}
          describedBy={lookNote}
          options={LOOKS}
          chosen={prefs.look}
          name={(l) => t(`ui.settings.look.${l}`)}
          onChoose={(look) => {
            store.set({ look });
          }}
        />
        <p id={lookNote} className={styles.note}>
          {t('ui.settings.look.desc')}
        </p>
      </div>

      <div className={styles.block}>
        <SectionHeading id={formatHead} className={styles.title}>
          {t('ui.settings.format')}
        </SectionHeading>
        <Radios
          labelledBy={formatHead}
          options={NUMBER_FORMATS}
          chosen={format}
          name={(f) => t(`ui.settings.format.${f}`)}
          onChoose={(f) => {
            act({ type: 'setSettings', numberFormat: f });
          }}
        />
      </div>

      <div className={styles.block}>
        <SectionHeading className={styles.title}>{t('ui.settings.device')}</SectionHeading>
        <p id={motionLabel} className={styles.label}>
          {t('ui.settings.motion')}
        </p>
        <Radios
          labelledBy={motionLabel}
          describedBy={motionNote}
          options={MOTIONS}
          chosen={prefs.motion}
          name={(m) => t(`ui.settings.motion.${m}`)}
          onChoose={(motion) => {
            store.set({ motion });
          }}
        />
        <p id={motionNote} className={styles.note}>
          {t('ui.settings.motion.desc')}
        </p>
        <Switch
          label={t('ui.settings.text')}
          on={prefs.text === 'large'}
          onChange={(on) => {
            store.set({ text: on ? 'large' : 'normal' });
          }}
        />
        <Switch
          label={t('ui.settings.vibration')}
          on={vibrates && prefs.vibration}
          disabled={!vibrates}
          note={vibrates ? undefined : t('ui.settings.vibration.none')}
          onChange={(vibration) => {
            store.set({ vibration });
          }}
        />
        {notify && <Notify notifier={notify} />}
      </div>

      {/* The volumes are live (Q11): «Музика» drives the music bus, «Звуки» ambience and SFX (SPEC §7.1, Q4). */}
      <div className={styles.block} role="group" aria-labelledby={soundHead}>
        <SectionHeading id={soundHead} className={styles.title}>
          {t('ui.settings.sound')}
        </SectionHeading>
        <Volume
          label={t('ui.settings.music')}
          value={prefs.music}
          onChange={(music) => {
            store.set({ music });
          }}
        />
        <Volume
          label={t('ui.settings.sfx')}
          value={prefs.sfx}
          onChange={(sfx) => {
            store.set({ sfx });
          }}
        />
      </div>

      <OfflineLimit />
      <RestorePurchases />
      {/* The web demo collects nothing, and the policy has no address yet (content/links.ts). */}
      {import.meta.env.MODE !== 'demo' && <Privacy />}
      <SaveTransfer />
    </section>
  );
}
