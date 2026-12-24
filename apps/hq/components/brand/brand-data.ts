import "server-only";

import type { BrandStudio } from "@duna/api";
import {
  advanceCardBackgrounds,
  createCardConceptWriter,
  createHiggsfieldCardBackgroundProvider,
  isCardBackgroundServiceConfigured,
  type CardBackgroundProvider,
} from "@duna/api/brand";
import { cache } from "react";
import { settle, type Loaded } from "@/components/setup/setup-data";
import { getServerCaller, getServerContext } from "@/lib/api";
import { demoStudio, isDemoBrand } from "./brand-demo";
import { hostedBrandStorage, isBrandStorageConfigured } from "./brand-storage";

/** The makers the background job may use here: only the ones set up. */
export async function cardBackgroundProviders(): Promise<
  Readonly<Record<string, CardBackgroundProvider>>
> {
  return (await isCardBackgroundServiceConfigured())
    ? { higgsfield: createHiggsfieldCardBackgroundProvider() }
    : {};
}

export interface BrandStudioView extends BrandStudio {
  /** Duna Hosting's file storage is set up (uploads can be kept). */
  readonly storageConfigured: boolean;
  readonly demo: boolean;
}

async function read(): Promise<Loaded<BrandStudioView>> {
  const caller = await getServerCaller();
  const loaded = await settle(() => caller.operator.brand.studio(), "brand");
  if (loaded.state !== "ok") return loaded;
  const demo = isDemoBrand();
  const studio = demo ? await demoStudio(loaded.data) : loaded.data;
  return {
    state: "ok",
    data: {
      ...studio,
      demo,
      storageConfigured: demo || isBrandStorageConfigured(),
      cardBackground: {
        ...studio.cardBackground,
        // A finished video has to be kept somewhere: both are needed.
        configured:
          studio.cardBackground.configured &&
          (demo || isBrandStorageConfigured()),
      },
    },
  };
}

/** The brand tools' read for a page render. */
export const loadBrandStudio = cache(read);

/**
 * The same read for an open studio that is waiting on a video: first gives
 * this club's request a turn of the background job, so the person need not
 * wait for the next minute's run.
 */
export async function refreshBrandStudio(): Promise<Loaded<BrandStudioView>> {
  if (!isDemoBrand() && isBrandStorageConfigured()) {
    const context = await getServerContext();
    const organizationId = context.actor?.organizationId;
    if (organizationId) {
      await advanceCardBackgrounds({
        providers: await cardBackgroundProviders(),
        storage: hostedBrandStorage,
        writeConcept: createCardConceptWriter(),
        now: new Date(),
        organizationId,
        limit: 2,
      });
    }
  }
  return read();
}
