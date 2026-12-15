// «Ще › Крамниця» (plan M8-12; SPEC §4.1–§4.5, §16; ADR 010/021): a lazy page of the «Ще» menu.
//   head      the pysanky held (a gain hops it, «+N» beside it) and the pysanka-craft fact (§16).
//   Дарунок   5 pysanky for an ad (moved here from «Календар»): only while an ad can show or with «Без реклами».
//   За писанки the sinks — the 3rd raid squad, offline hours, «Попутний вітер» — each with «зараз → після» from core's
//             `sinkView` (the same step the action runs), its price, the pysanky still short, or why it is not sold.
//   Прикраси  the cosmetic sets (`setView`): for pysanky, locked before their land, the starter set only with its
//             product; an owned set lists its items with «Вдягнути» / «Зняти» (`equipCosmetic`).
//   Покупки   the products Play sells now, priced only by Play (`formattedPrice`): no product → no card; the
//             starter pack one card until land 3; «Куплено» once held. The web build: one line, no purchases chunk.
// Buying goes only through `Purchases.buy` (the platform grants by its protocol, the UI never does): an order shows its
// PENDING, failure or «Куплено» (from `PurchaseGranted`); saving off → buying off with the reason. Several buys stand
// at once: each is a compact wood control in a 1-px gold rim (ui.md), never solid gold; off = flat with the reason in
// words. §4.5: nothing here pops up — the page shows only when the player opens it. The sinks' and products' icons come
// from the shop's own lazy sheet (`ShopIcon`, M8-13); the pysanka beside counts and prices is the `ui` currency.
import '../../i18n/areas/shop.ts';
import '../../i18n/areas/ads.ts';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ADS, COSMETIC_SET_IDS, COSMETICS, type CosmeticId, type CosmeticSetId } from '../../content/monetization.ts';
import { landOf } from '../../content/lands.ts';
import { COSMETIC_SETS, PRODUCT_IDS, PRODUCTS, SHOP_UI, type ProductId } from '../../content/products.ts';
import type { ShopAction, ShopSinkId } from '../../core/actions.ts';
import type { Big } from '../../core/big.ts';
import type { GameEvent } from '../../core/events.ts';
import type { GameState } from '../../core/state.ts';
import {
  applyShop,
  productView,
  setView,
  SHOP_SINK_IDS,
  sinkView,
  type SetView,
  type SinkView,
} from '../../core/systems/shop.ts';
import type { Purchases, StoreProduct } from '../../platform/store.ts';
import { usePlace } from '../adPlace.ts';
import { changeLineParts } from '../effectText.ts';
import { sameView, useDispatchWith, useGame, useGameEvents } from '../hooks/useGame.ts';
import { useText, type Text } from '../hooks/useText.ts';
import { grantedText } from '../rewards.ts';
import { PRODUCT_ICON, SET_ICON, SINK_ICON } from '../shopIcons.ts';
import { useTransferHost } from '../transferHost.ts';
import { AdButton, AdNote, AdScope } from './AdButton.tsx';
import { useCoinLaunch } from './CoinFlight.tsx';
import { Icon } from './Icon.tsx';
import { ShopIcon } from './ShopIcon.tsx';
import { SectionHeading } from './Rushnyk.tsx';
import skin from '../skin.module.css';
import styles from './ShopPage.module.css';

const selectPysanky = (s: GameState): number => s.currencies.pysanky;

interface News {
  readonly id: number;
  readonly text: string;
}

/** The page's read-outs (role=status: a new key per line, so the same words are read again) and its pysanky gains. */
function useShopNews(): { readonly said: News | null; readonly gain: News | null } {
  const text = useText();
  const [said, setSaid] = useState<News | null>(null);
  const [gain, setGain] = useState<News | null>(null);
  useGameEvents((events) => {
    let n = 0;
    let line: string | null = null;
    for (const e of events) {
      const r = newsOf(text, e);
      if (r === null) continue;
      n += r.pysanky;
      line = r.line;
    }
    if (line !== null) {
      const said = line;
      setSaid((prev) => ({ id: (prev?.id ?? 0) + 1, text: said }));
    }
    if (n > 0) setGain((prev) => ({ id: (prev?.id ?? 0) + 1, text: text.t('ui.shop.gain', { n: text.num(n) }) }));
  });
  return { said, gain };
}

/** What an event of this page says, and the pysanky it brought. */
function newsOf(text: Text, e: GameEvent): { readonly line: string; readonly pysanky: number } | null {
  const got = (pysanky: number): string => grantedText(text, { currency: 'pysanky', amount: pysanky });
  switch (e.type) {
    case 'GiftReceived':
      return { line: text.t('ui.quest.claimed', { reward: got(e.pysanky) }), pysanky: e.pysanky };
    case 'SinkBought': {
      const name = text.t(`shop.sink.${e.id}.name`);
      const line =
        e.ducats === null
          ? text.t('ui.shop.bought', { name })
          : text.t('ui.shop.boughtWith', {
              name,
              granted: grantedText(text, { currency: 'ducats', amount: e.ducats }),
            });
      return { line, pysanky: 0 };
    }
    case 'CosmeticSetBought':
      return { line: text.t('ui.shop.bought', { name: text.t(COSMETIC_SETS[e.set].nameKey) }), pysanky: 0 };
    case 'PurchaseGranted': {
      const name = text.t(PRODUCTS[e.productId].nameKey);
      const line =
        e.pysanky > 0
          ? text.t('ui.shop.boughtWith', { name, granted: got(e.pysanky) })
          : text.t('ui.shop.bought', { name });
      return { line, pysanky: e.pysanky };
    }
    default:
      return null;
  }
}

function Said({ said }: { readonly said: News | null }) {
  return (
    <p className={styles.said} role="status" data-said="">
      {said && <span key={said.id}>{said.text}</span>}
    </p>
  );
}

function useShop(): (action: ShopAction) => readonly GameEvent[] {
  const send = useDispatchWith();
  return useCallback((action: ShopAction) => send((s, at) => applyShop(s, action, at)), [send]);
}

export function ShopPage() {
  const text = useText();
  const pysanky = useGame(selectPysanky);
  const { said, gain } = useShopNews();
  const host = useTransferHost();
  return (
    <section className={styles.page} aria-label={text.t('ui.more.shop')} tabIndex={-1} data-page="shop">
      <div className={styles.head}>
        <p className={styles.have} data-pysanky="">
          {/* A gain remounts the counter (its hop) and the «+N»; «менше руху»: no hop, the «+N» only fades. */}
          <span key={gain?.id ?? 0} className={styles.count} data-hop={gain ? '' : undefined}>
            <Icon id="pysanka" />
            {text.t('ui.shop.have', { count: text.num(pysanky) })}
          </span>
          {gain && (
            <span key={gain.id} className={styles.gain} aria-hidden="true" data-gain="">
              {gain.text}
            </span>
          )}
        </p>
      </div>
      <Gift />
      <Sinks />
      <Cosmetics />
      <PlayProducts play={host?.play === true} purchases={host?.purchases} />
      {/* The craft's fact (§16) closes the page: the sinks stand on the first screen. */}
      <p className={styles.fact} data-fact="">
        {text.t('ui.shop.fact')}
      </p>
      <Said said={said} />
    </section>
  );
}

/** «Дарунок» (SPEC §4.3): only while an ad can show for it or with «Без реклами»; its «▶» line under the button. */
export function Gift() {
  return (
    <AdScope>
      <GiftCard />
    </AdScope>
  );
}

function GiftCard() {
  const text = useText();
  const place = usePlace('gift');
  const titleId = useId();
  if (place.state.kind === 'hidden' && !place.failed) return null;
  const reward = text.t('reward.pysanky', { count: ADS.placements.gift.reward.pysanky });
  return (
    <section className={styles.gift} aria-labelledby={titleId} data-gift="">
      <p id={titleId} className={styles.giftTitle}>
        <Icon id="pysanka" />
        {text.t('ui.ads.gift.heading', { reward })}
      </p>
      <p className={styles.quiet}>{text.t('ui.ads.gift.desc')}</p>
      <div className={styles.actions}>
        <AdButton
          place={place}
          words={text.t('ui.ads.gift.open')}
          what={text.t('ui.ads.gift.what', { reward })}
          className={styles.second}
          noteClass={styles.note}
        />
      </div>
      <AdNote className={styles.quiet} />
    </section>
  );
}

// --- sinks ---------------------------------------------------------------------------------------------------------

/** `sinkView` flattened for `sameView` (a Big compared by value). */
interface SinkLine {
  readonly kind: 'offer' | 'done';
  readonly price: number;
  readonly short: number;
  readonly reason: 'max' | 'full' | 'cap' | null;
  readonly now: number;
  readonly after: number;
  readonly ducats: Big | null;
  readonly left: number;
  readonly perDay: number;
}

function flat(v: SinkView): SinkLine {
  const buy =
    v.buy.kind === 'offer'
      ? { kind: 'offer' as const, price: v.buy.price, short: v.buy.short, reason: null }
      : { kind: 'done' as const, price: 0, short: 0, reason: v.buy.reason };
  return v.id === 'tailwind'
    ? { ...buy, now: 0, after: 0, ducats: v.ducats, left: v.left, perDay: v.perDay }
    : { ...buy, now: v.now, after: v.after, ducats: null, left: 0, perDay: 0 };
}

function Sinks() {
  const text = useText();
  const head = useId();
  return (
    <section className={styles.section} aria-labelledby={head} data-sinks="">
      <SectionHeading id={head} className={styles.heading} first>
        {text.t('ui.shop.sinks')}
      </SectionHeading>
      <ul className={styles.list}>
        {SHOP_SINK_IDS.map((id) => (
          <SinkCard key={id} id={id} />
        ))}
      </ul>
    </section>
  );
}

/** Tokens joined by « · » through the skin's dot list (the dot never starts or ends a line, ui.md). */
function Dots({ items, className }: { readonly items: readonly ReactNode[]; readonly className: string | undefined }) {
  return (
    <span className={[className, skin.dotList].join(' ')}>
      <span className={skin.dotRow}>
        {items.map((item, i) => (
          <span key={i} className={skin.dotItem} data-dot-item="">
            {i > 0 && <span className={skin.dotSep}> · </span>}
            {item}
          </span>
        ))}
      </span>
    </span>
  );
}

/** «Загони: 2 → 3» — the change one atomic box, never broken before the arrow. */
function Change({
  text,
  k,
  now,
  after,
}: {
  readonly text: Text;
  readonly k: string;
  readonly now: string;
  readonly after: string | null;
}) {
  const p = changeLineParts(text, k, {}, now, after);
  return (
    <span className={styles.desc}>
      {p.head}
      {p.glue !== '' && <span className={styles.change}>{p.glue}</span>}
    </span>
  );
}

function SinkCard({ id }: { readonly id: ShopSinkId }) {
  const text = useText();
  const v = useGame(
    useCallback((s: GameState) => flat(sinkView(s, id)), [id]),
    sameView,
  );
  const shop = useShop();
  const launch = useCoinLaunch();
  const noteId = useId();
  // A double tap buys once (a daily sink would take two of today's four).
  const guard = useRef(false);
  const name = text.t(`shop.sink.${id}.name`);
  const left = text.t('ui.shop.left', { left: v.left, perDay: v.perDay });
  const line =
    id === 'tailwind' ? (
      <Dots
        className={[styles.desc, styles.flowing].join(' ')}
        items={
          v.ducats === null
            ? [left]
            : [
                text.t('ui.shop.sink.tailwind', { value: grantedText(text, { currency: 'ducats', amount: v.ducats }) }),
                left,
              ]
        }
      />
    ) : (
      <Change
        text={text}
        k={`ui.shop.sink.${id}`}
        now={id === 'offlineHour' ? text.dur(v.now) : text.num(v.now)}
        after={v.kind === 'done' ? null : id === 'offlineHour' ? text.dur(v.after) : text.num(v.after)}
      />
    );
  return (
    <li className={styles.card} data-sink={id}>
      <span className={styles.socket}>
        <ShopIcon id={SINK_ICON[id]} />
      </span>
      <span className={styles.body}>
        <span className={styles.name}>{name}</span>
        {line}
      </span>
      {v.kind === 'done' ? (
        <span className={styles.done} data-done={v.reason ?? ''}>
          {text.t(`ui.shop.done.${v.reason ?? 'max'}`, { time: text.dur(v.now) })}
        </span>
      ) : (
        <span className={styles.buyBox}>
          <button
            type="button"
            className={styles.buy}
            disabled={v.short > 0}
            aria-label={text.t('ui.shop.buyLabel', { name, price: text.t('ui.shop.price', { count: v.price }) })}
            aria-describedby={v.short > 0 ? noteId : undefined}
            data-buy={id}
            onClick={(e) => {
              if (guard.current) return;
              guard.current = true;
              setTimeout(() => {
                guard.current = false;
              }, SHOP_UI.tapGuardMs);
              const from = e.currentTarget;
              for (const ev of shop({ type: 'buySink', id }))
                if (ev.type === 'SinkBought' && ev.ducats !== null)
                  launch(from, { currency: 'ducats', amount: ev.ducats });
            }}
          >
            <Icon id="pysanka" />
            {text.num(v.price)}
          </button>
          {v.short > 0 && (
            <span id={noteId} className={styles.note} data-short="">
              {text.t('ui.shop.short', { count: v.short })}
            </span>
          )}
        </span>
      )}
    </li>
  );
}

// --- cosmetics -----------------------------------------------------------------------------------------------------

function Cosmetics() {
  const text = useText();
  const head = useId();
  return (
    <section className={styles.section} aria-labelledby={head} data-cosmetics="">
      <SectionHeading id={head} className={styles.heading}>
        {text.t('ui.shop.cosmetics')}
      </SectionHeading>
      <ul className={styles.list}>
        {COSMETIC_SET_IDS.map((set) => (
          <SetCard key={set} set={set} />
        ))}
      </ul>
    </section>
  );
}

const sameSet = (a: SetView, b: SetView): boolean =>
  a.kind === b.kind && (a.kind !== 'offer' || b.kind !== 'offer' || (a.price === b.price && a.short === b.short));

function SetCard({ set }: { readonly set: CosmeticSetId }) {
  const text = useText();
  const v = useGame(
    useCallback((s: GameState) => setView(s, set), [set]),
    sameSet,
  );
  const shop = useShop();
  const noteId = useId();
  const name = text.t(COSMETIC_SETS[set].nameKey);
  const items: readonly CosmeticId[] = COSMETIC_SETS[set].items;
  return (
    <li className={[styles.card, styles.set].join(' ')} data-set={set} data-kind={v.kind}>
      <span className={styles.socket}>
        <ShopIcon id={SET_ICON[set]} big />
      </span>
      <span className={styles.body}>
        <span className={styles.name}>{name}</span>
        {v.kind !== 'owned' && (
          <Dots
            className={[styles.desc, styles.names].join(' ')}
            items={items.map((id) => text.t(COSMETICS[id].nameKey))}
          />
        )}
        {v.kind === 'locked' && (
          <span className={styles.desc}>{text.t('ui.shop.set.locked', { land: text.t(landOf(v.land).nameKey) })}</span>
        )}
        {v.kind === 'product' && <span className={styles.desc}>{text.t('ui.shop.set.product')}</span>}
      </span>
      {v.kind === 'offer' && (
        <span className={styles.buyBox}>
          <button
            type="button"
            className={styles.buy}
            disabled={v.short > 0}
            aria-label={text.t('ui.shop.buyLabel', { name, price: text.t('ui.shop.price', { count: v.price }) })}
            aria-describedby={v.short > 0 ? noteId : undefined}
            data-buy={set}
            onClick={() => {
              shop({ type: 'buyCosmetic', set });
            }}
          >
            <Icon id="pysanka" />
            {text.num(v.price)}
          </button>
          {v.short > 0 && (
            <span id={noteId} className={styles.note} data-short="">
              {text.t('ui.shop.short', { count: v.short })}
            </span>
          )}
        </span>
      )}
      {v.kind === 'owned' && (
        <ul className={styles.items}>
          {items.map((id) => (
            <ItemLine key={id} id={id} />
          ))}
        </ul>
      )}
    </li>
  );
}

function ItemLine({ id }: { readonly id: CosmeticId }) {
  const text = useText();
  const shop = useShop();
  const { slot, nameKey } = COSMETICS[id];
  const on = useGame(useCallback((s: GameState) => s.shop.equipped[slot] === id, [slot, id]));
  const name = text.t(nameKey);
  return (
    <li className={styles.item} data-item={id} data-worn={on ? '' : undefined}>
      <span className={styles.itemName}>
        <span>{name}</span>
        {on && (
          <span className={styles.worn} data-worn-badge="">
            {text.t('ui.shop.worn')}
          </span>
        )}
      </span>
      <button
        type="button"
        className={styles.second}
        aria-label={text.t(on ? 'ui.shop.takeOffLabel' : 'ui.shop.wearLabel', { name })}
        onClick={() => {
          shop({ type: 'equipCosmetic', slot, id: on ? null : id });
        }}
      >
        {text.t(on ? 'ui.shop.takeOff' : 'ui.shop.wear')}
      </button>
    </li>
  );
}

// --- Play products -------------------------------------------------------------------------------------------------

/** An order's state on its card (UI memory; the grant itself is the platform's). */
type OrderState = 'idle' | 'busy' | 'pending' | 'failed' | 'unsaved';

type Listing =
  | { readonly kind: 'loading' }
  | { readonly kind: 'none' }
  | { readonly kind: 'ready'; readonly purchases: Purchases; readonly products: readonly StoreProduct[] };

function PlayProducts({
  play,
  purchases,
}: {
  readonly play: boolean;
  readonly purchases: (() => Promise<Purchases>) | undefined;
}) {
  const text = useText();
  const head = useId();
  const [listing, setListing] = useState<Listing>({ kind: 'loading' });
  // «Спробувати ще раз» asks again (the effect re-runs on a new attempt).
  const [attempt, setAttempt] = useState(0);
  const [orders, setOrders] = useState<Readonly<Partial<Record<ProductId, OrderState>>>>({});
  const mark = useCallback((id: ProductId, st: OrderState | null) => {
    setOrders((o) => ({ ...o, [id]: st ?? 'idle' }));
  }, []);
  useEffect(() => {
    if (!play || !purchases) return undefined;
    // Read through a call: the checks after an `await` see the cleanup's flip (a plain read is narrowed to true).
    const run = { live: true };
    const alive = (): boolean => run.live;
    let stop = (): void => undefined;
    setListing({ kind: 'loading' });
    // No answer in time (Play hangs): say so, with the retry — never a loading line for good.
    const timer = setTimeout(() => {
      if (alive()) setListing((l) => (l.kind === 'loading' ? { kind: 'none' } : l));
    }, SHOP_UI.productsWaitMs);
    purchases()
      .then(async (p) => {
        // Closed before the chunk came: subscribe nothing (the cleanup already ran).
        if (!alive()) return;
        stop = p.onReport((id, pending) => {
          if (alive()) mark(id, pending ? 'pending' : null);
        });
        const products = await p.products();
        if (alive()) setListing(products.length === 0 ? { kind: 'none' } : { kind: 'ready', purchases: p, products });
      })
      .catch(() => {
        if (alive()) setListing({ kind: 'none' });
      });
    return () => {
      run.live = false;
      clearTimeout(timer);
      stop();
    };
  }, [play, purchases, mark, attempt]);
  useGameEvents((events) => {
    for (const e of events) if (e.type === 'PurchaseGranted') mark(e.productId, null);
  });
  const body = !play ? (
    <p className={styles.line} data-web="">
      {text.t('ui.shop.web')}
    </p>
  ) : listing.kind === 'loading' ? (
    <p className={styles.line} role="status">
      {text.t('ui.shop.loading')}
    </p>
  ) : listing.kind === 'none' ? (
    <div className={styles.retry} data-none="">
      <p className={styles.quiet}>{text.t('ui.shop.none')}</p>
      <button
        type="button"
        className={styles.second}
        onClick={() => {
          setAttempt((n) => n + 1);
        }}
      >
        {text.t('ui.shop.retry')}
      </button>
    </div>
  ) : (
    <ul className={styles.list}>
      {PRODUCT_IDS.map((id) => {
        const product = listing.products.find((p) => p.productId === id);
        // No product from Play (or no price) → no card (SPEC §4.4).
        if (!product || product.price === '') return null;
        return (
          <ProductCard
            key={id}
            id={id}
            price={product.price}
            order={orders[id]}
            onStall={() => {
              // No answer from Play in time: the retry line, the button on again (a late grant still lands).
              setOrders((o) => (o[id] === 'busy' ? { ...o, [id]: 'failed' } : o));
            }}
            onBuy={() => {
              const p = listing.purchases;
              if (!p.canBuy()) {
                mark(id, 'unsaved');
                return;
              }
              mark(id, 'busy');
              p.buy(id).then(
                (r) => {
                  // `sent`: Play reports the purchase (PENDING, or PURCHASED → the grant clears the mark).
                  setOrders((o) =>
                    o[id] !== 'busy'
                      ? o
                      : { ...o, [id]: r === 'failed' ? 'failed' : r === 'unsaved' ? 'unsaved' : 'idle' },
                  );
                },
                () => {
                  mark(id, 'failed');
                },
              );
            }}
          />
        );
      })}
    </ul>
  );
  return (
    <section className={styles.section} aria-labelledby={head} data-products="">
      <SectionHeading id={head} className={styles.heading}>
        {text.t('ui.shop.play')}
      </SectionHeading>
      {body}
      {/* Bought before (another phone, a reinstall): the way back is in Settings. */}
      {play && (
        <p className={styles.line} data-restore-hint="">
          {text.t('ui.shop.restoreHint')}
        </p>
      )}
    </section>
  );
}

const productDesc = (text: Text, id: ProductId, n: number): string => {
  const pysanky = text.t('reward.pysanky', { count: n });
  return id === 'noAds'
    ? text.t('ui.shop.product.noAds.desc')
    : id === 'starter'
      ? text.t('ui.shop.product.starter.desc', { pysanky })
      : text.t('ui.shop.product.basket.desc', { pysanky });
};

function ProductCard({
  id,
  price,
  order,
  onBuy,
  onStall,
}: {
  readonly id: ProductId;
  readonly price: string;
  readonly order: OrderState | undefined;
  readonly onBuy: () => void;
  /** The order stayed busy for `SHOP_UI.orderWaitMs`. */
  readonly onStall: () => void;
}) {
  const text = useText();
  const noteId = useId();
  // An order never stays «Зачекай…» for good (Play hangs): after the wait, the failure line with the button on.
  // `onStall` is a new closure each render: the wait starts once per busy spell and calls the latest one.
  const stall = useRef(onStall);
  stall.current = onStall;
  const busy = order === 'busy';
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setTimeout(() => {
      stall.current();
    }, SHOP_UI.orderWaitMs);
    return () => {
      clearTimeout(timer);
    };
  }, [busy]);
  const view = useGame(
    useCallback((s: GameState) => productView(s, id), [id]),
    sameView,
  );
  if (view.kind === 'gone') return null;
  const name = text.t(PRODUCTS[id].nameKey);
  const note = order === undefined || order === 'idle' ? null : text.t(`ui.shop.${order}`);
  return (
    <li className={styles.card} data-product={id} data-order={order === 'idle' ? undefined : order}>
      <span className={styles.socket}>
        <ShopIcon id={PRODUCT_ICON[id]} big />
      </span>
      <span className={styles.body}>
        <span className={styles.name}>{name}</span>
        <span className={styles.desc}>{productDesc(text, id, view.pysanky)}</span>
      </span>
      {view.kind === 'owned' ? (
        <span className={styles.done} data-owned="">
          {text.t('ui.shop.owned')}
        </span>
      ) : (
        <span className={styles.buyBox}>
          <button
            type="button"
            className={styles.buy}
            disabled={order === 'busy' || order === 'pending' || order === 'unsaved'}
            aria-busy={order === 'busy' || undefined}
            aria-label={text.t('ui.shop.buyLabel', { name, price })}
            aria-describedby={note === null ? undefined : noteId}
            data-buy={id}
            onClick={onBuy}
          >
            {price}
          </button>
        </span>
      )}
      {/* Always mounted: an inserted region is not announced (PENDING, a failure, saving off, «Зачекай…»). A sentence:
          its own line across the card, never a narrow column under the price (M8-19). */}
      {view.kind !== 'owned' && (
        <span id={noteId} className={note === null ? styles.said : styles.orderNote} role="status" data-note={order}>
          {note}
        </span>
      )}
    </li>
  );
}
