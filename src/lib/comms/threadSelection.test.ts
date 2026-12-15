import { describe, it, expect } from "vitest";
import { nextThreadSelection } from "./threadSelection";

/**
 * The failure this guards against is not a crash. It is opening somebody
 * else's conversation and looking exactly like success: the clinic clicks a
 * message on Asha's record, the inbox shows the newest thread for an instant
 * because the list has not arrived, and whoever is reading believes the
 * messages in front of them are Asha's.
 */
const ASHA = "+919686610312";
const OTHER = "+919876543210";

describe("nextThreadSelection", () => {
  it("opens the thread it was sent to", () => {
    expect(
      nextThreadSelection({
        current: null,
        available: [OTHER, ASHA],
        wanted: ASHA,
        honoured: false,
      }),
    ).toEqual({ phone: ASHA, honoured: true, wait: false });
  });

  it("WAITS rather than showing the newest while the list is still loading", () => {
    // The whole point. Falling through here is what opens the wrong chat.
    expect(
      nextThreadSelection({
        current: null,
        available: [],
        wanted: ASHA,
        honoured: false,
      }),
    ).toEqual({ phone: null, honoured: false, wait: true });
  });

  it("takes the wanted thread once the list arrives", () => {
    const first = nextThreadSelection({
      current: null,
      available: [],
      wanted: ASHA,
      honoured: false,
    });
    const then = nextThreadSelection({
      current: first.phone,
      available: [OTHER, ASHA],
      wanted: ASHA,
      honoured: first.honoured,
    });
    expect(then.phone).toBe(ASHA);
    expect(then.honoured).toBe(true);
  });

  it("stops waiting when that number has no conversation at all", () => {
    // Otherwise the inbox would sit empty for good on a number nobody has
    // ever replied from.
    const out = nextThreadSelection({
      current: null,
      available: [OTHER],
      wanted: "+910000000000",
      honoured: false,
    });
    expect(out).toEqual({ phone: OTHER, honoured: true, wait: false });
  });

  it("lets go once honoured, so a later render cannot drag the user back", () => {
    // They arrived on Asha's thread, then picked another. A re-render must
    // not pull them out of it.
    expect(
      nextThreadSelection({
        current: OTHER,
        available: [OTHER, ASHA],
        wanted: ASHA,
        honoured: true,
      }),
    ).toEqual({ phone: OTHER, honoured: true, wait: false });
  });

  it("keeps whatever is open when nobody asked for anything", () => {
    expect(
      nextThreadSelection({
        current: OTHER,
        available: [OTHER, ASHA],
        honoured: false,
      }),
    ).toEqual({ phone: OTHER, honoured: false, wait: false });
  });

  it("falls back to the newest when the open thread disappears", () => {
    // A filter or a date range can drop it out of the list.
    expect(
      nextThreadSelection({
        current: "+91999",
        available: [OTHER, ASHA],
        honoured: false,
      }).phone,
    ).toBe(OTHER);
  });

  it("shows nothing when there is nothing", () => {
    expect(
      nextThreadSelection({ current: null, available: [], honoured: false }),
    ).toEqual({ phone: null, honoured: false, wait: false });
  });

  it("does not wait on an empty list when no number was asked for", () => {
    // wait is only ever about honouring a request; with none, there is
    // nothing to wait for and the inbox should settle immediately.
    expect(
      nextThreadSelection({
        current: null,
        available: [],
        wanted: null,
        honoured: false,
      }).wait,
    ).toBe(false);
  });
});
