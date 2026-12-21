import { getSerializableConnectionOptions } from "@/wab/server/db/DbCon";
import { DbMgr } from "@/wab/server/db/DbMgr";
import { LoaderBundleOutput } from "@/wab/server/loader/module-bundler";
import {
  isRevisionToSync,
  makeRevisionSpec,
  mkRevisionToSync,
  parseProjectIdSpec,
  resolveProjectDeps,
  VersionToSync,
} from "@/wab/server/loader/resolve-projects";
import { logger, withSpan } from "@/wab/server/observability";
import {
  loaderBundleCacheCounter,
  LoaderCacheKind,
  loaderCodegenCacheCounter,
} from "@/wab/server/promstats";
<<<<<<< HEAD
import { withSpan, withTimeSpent } from "@/wab/server/util/apm-util";
import {
=======
import {
  hasS3CacheEntry,
>>>>>>> upstream/master
  tryGetS3CacheEntry,
  upsertS3CacheEntry,
} from "@/wab/server/util/s3-util";
import {
  CachedCodegenOutputBundle,
  ComponentReference,
} from "@/wab/server/workers/codegen";
import { logCodegenFailure } from "@/wab/server/workers/ep-codegen-failure-log";
import { PlasmicWorkerPool } from "@/wab/server/workers/pool";
import { ensureDevFlags } from "@/wab/server/workers/worker-utils";
import { ProjectId } from "@/wab/shared/ApiSchema";
import { ExportOpts, ExportPlatformOptions } from "@/wab/shared/codegen/types";
import { unzip3 } from "@/wab/shared/collections";
import { tuple } from "@/wab/shared/common";
import { LocalizationKeyScheme } from "@/wab/shared/localization";
import { createHash } from "crypto";

/**
 * This is used for busting codegen caches.  You should increment this number if
 * any of our cached codegen responses should be considered _invalid_.  You don't
 * need to increment this if new codegen responses have changed but cached ones are
 * still valid.  Mostly this is for when there is a _bug_ in the generated code.
 *
 * This should be part of any cacheable request as `cb={LOADER_CACHE_BUST}` and as
 * part of the key in our S3 loader cache.
 *
 * Note that incrementing this number is EXPENSIVE and will create a huge volume of
 * codegen requests!  Provision codegen cluster appropriately.
 *
 * 17 - bumped for using shortened css class names
 * 18 - started returning list of component refs in codegen response to handle errors
 * 19 - fix css class name generation
 * 20 - style token overrides
 * 21 - cached outputs with appDir=true include removed imports
 * 22 - placeholder render modules and css are no longer emitted for non-hostless code components
 * 23 - normalize invalid code component identifiers in loader output
 */
export const LOADER_CACHE_BUST = "23";

/**
 * This represents the version of the loader API wire format; should reflect the
 * latest number noted in Api of loader-core package.  You should bump this number in
 * loader-core and here to reflect any BACKWARDS-INCOMPATIBLE response changes;
 * it will then invalidate the previously cached responses.
 *
 * See past loader versions documented at server/routes/loader.ts. Update that list if
 * you bump this version!
 */
export const LATEST_LOADER_VERSION = 10;

export const LOADER_ASSETS_BUCKET =
  process.env.LOADER_ASSETS_BUCKET ?? "plasmic-loader-assets-dev";

export async function genPublishedLoaderCodeBundle(
  dbMgr: DbMgr,
  pool: PlasmicWorkerPool,
  opts: {
    source: "prefill" | "live";
    platform?: string;
    platformOptions: ExportPlatformOptions;
    projectVersions: Record<string, VersionToSync>;
    loaderVersion: number;
    browserOnly: boolean;
    i18nKeyScheme: LocalizationKeyScheme | undefined;
    i18nTagPrefix: string | undefined;
    skipHead?: boolean;
  },
) {
  const { projectVersions } = opts;

<<<<<<< HEAD
  // EP: Fast path — check S3 for a pre-built bundle before any dep resolution
  // or DB work. Returns early on a warm hit; falls through on miss.
  const cachedBundle = await tryGetCachedPublishedBundle(projectVersions, opts);
  if (cachedBundle !== null) {
=======
  const buildOpts = {
    ...opts,
    mode: "production" as const,
    kind: "published" as const,
  };
  const cachedBundle = await tryGetCachedBundle(buildOpts);
  if (cachedBundle) {
>>>>>>> upstream/master
    return cachedBundle;
  }

  const allProjectVersions = await withSpan(
    "loader-resolve-deps",
    async () => ({
      ...(await resolveProjectDeps(dbMgr, projectVersions)),
      ...projectVersions,
    }),
<<<<<<< HEAD
    undefined,
    {
      project_count: Object.keys(projectVersions).length,
      project_ids: Object.keys(projectVersions),
      projects: Object.entries(projectVersions).map(
        ([id, v]) => `${id}@${v.version}`
      ),
    }
=======
    `Project versions ${JSON.stringify(projectVersions)}`,
>>>>>>> upstream/master
  );

  await ensureDevFlags(dbMgr);

  return await genLoaderCodeBundleForProjectVersions(
    allProjectVersions,
    pool,
    buildOpts,
  );
}

interface RevisionBundleOptions extends ExportOptsInputs {
  source: "live";
  projectRevisions: Record<string, string>;
  browserOnly: boolean;
}

function revisionBundleOptions(opts: RevisionBundleOptions) {
  const projectVersions: Record<string, VersionToSync> = Object.fromEntries(
    Object.entries(opts.projectRevisions).map(([projectId, revisionId]) => [
      projectId,
      mkRevisionToSync(revisionId),
    ]),
  );

  return {
    ...opts,
    projectVersions,
    mode: "development" as const,
    kind: "revision" as const,
  };
}

export async function hasRevisionLoaderBundle(opts: RevisionBundleOptions) {
  const exportOpts = makeExportOpts(opts);
  const key = makeBundleBucketPath({
    ...revisionBundleOptions(opts),
    platform: exportOpts.platform,
    exportOpts,
  });
  return hasS3CacheEntry({
    bucket: LOADER_ASSETS_BUCKET,
    key,
    timeoutMs: 5000,
  });
}

export async function genRevisionLoaderCodeBundle(
  dbMgr: DbMgr,
  pool: PlasmicWorkerPool,
  opts: RevisionBundleOptions,
  fresh = false,
) {
  const buildOpts = revisionBundleOptions(opts);
  if (!fresh) {
    const cached = await tryGetCachedBundle(buildOpts);
    if (cached) {
      return cached;
    }
  }

  const { projectVersions } = buildOpts;
  const allProjectVersions = await withSpan(
    "loader-resolve-deps",
    async () => ({
      ...(await resolveProjectDeps(dbMgr, projectVersions)),
      ...projectVersions,
    }),
    `Project revisions ${JSON.stringify(opts.projectRevisions)}`,
  );

  await ensureDevFlags(dbMgr);

  return await genLoaderCodeBundleForProjectVersions(allProjectVersions, pool, {
    ...buildOpts,
    fresh,
  });
}

async function genLoaderCodeBundleForProjectVersions(
  projectVersions: Record<string, VersionToSync>,
  pool: PlasmicWorkerPool,
  opts: {
    source: "prefill" | "live";
    platform?: string;
    platformOptions: ExportPlatformOptions;
    mode: BundleKeyMode;
    kind: LoaderCacheKind;
    fresh?: boolean;
    loaderVersion: number;
    browserOnly: boolean;
    i18nKeyScheme?: LocalizationKeyScheme;
    i18nTagPrefix: string | undefined;
    skipHead?: boolean;
  },
) {
<<<<<<< HEAD
  const exportOpts = makeExportOpts(opts); // EP: extracted helper

  const codegenProject = async (
    projectId: string,
    version: string | undefined,
    indirect: boolean
  ) => {
    const pendingCodegen = pool.exec("codegen", [
=======
  const exportOpts = makeExportOpts(opts);

  const codegenProject = async (projectId: string, v: VersionToSync) => {
    const res = await pool.exec("codegen", [
>>>>>>> upstream/master
      {
        scheme: "blackbox",
        connectionOptions: getSerializableConnectionOptions(),
        projectId,
        exportOpts: exportOpts,
        maybeVersionOrTag: v.version,
        revisionId: v.revisionId,
        indirect: v.indirect,
        skipChecksums: true,
      },
    ]);
    const res = await pendingCodegen.catch(
      logCodegenFailure("loader-codegen-project-failed", {
        project_id: projectId,
        project_version: version,
        indirect,
      })
    );

    return tuple(res.output, res.componentDeps, res.componentRefs);
  };

  const [outputBundles, componentDeps, componentRefs] = unzip3(
    await withSpan(
      "loader-codegen",
      async () =>
        await Promise.all(
          Object.entries(projectVersions).map(async ([projectId, v]) => {
<<<<<<< HEAD
            const branches = await dbMgr.listBranchesForProject(
              projectId as ProjectId
            );
            const maybeBranch = branches.find(
              (branch) => branch.name === v.version
            );

            // If version is a branch name, we want to get the latest of that branch
            if (v.version === "latest" || maybeBranch) {
              // If no explicit version, then we cannot cache; just perform the codegen
              const { result, spentTime } = await withTimeSpent(() =>
                codegenProject(projectId, v.version, v.indirect)
              );
              logger().info("loader-codegen-project", {
                project_id: projectId,
                project_version: v.version,
                indirect: v.indirect,
                duration_ms: spentTime,
              });
              return result;
=======
            if (opts.fresh) {
              return await codegenProject(projectId, v);
>>>>>>> upstream/master
            } else {
              const codegenKey = makeCodegenBucketPath({
                projectId,
                version: v,
                exportOpts,
              });
              const { data: codegenResult, cacheHit: codegenCacheHit } =
                await upsertS3CacheEntry<
                  [
                    CachedCodegenOutputBundle,
                    Record<string, string[]>,
                    ComponentReference[],
                  ]
                >({
                  bucket: LOADER_ASSETS_BUCKET,
                  key: codegenKey,
<<<<<<< HEAD
                  compute: async () => {
                    const { result, spentTime } = await withTimeSpent(() =>
                      codegenProject(projectId, v.version, v.indirect)
                    );
                    logger().info("loader-codegen-project", {
                      project_id: projectId,
                      project_version: v.version,
                      indirect: v.indirect,
                      duration_ms: spentTime,
                    });
                    return result;
                  },
=======
                  compute: async () => await codegenProject(projectId, v),
>>>>>>> upstream/master
                  serialize: (obj) => JSON.stringify(obj),
                  deserialize: (str) => JSON.parse(str),
                });
              loaderCodegenCacheCounter.inc({
                result: codegenCacheHit ? "hit" : "miss",
                source: opts.source,
                kind: opts.kind,
              });
              if (!codegenCacheHit && opts.source === "live") {
                logger.info(
                  `Loader codegen cache miss for live request: ${codegenKey}`,
                );
              }
              return codegenResult;
            }
          }),
        ),
<<<<<<< HEAD
      undefined,
      {
        platform: opts.platform,
        loader_version: opts.loaderVersion,
        browser_only: opts.browserOnly,
        project_count: Object.keys(projectVersions).length,
        project_versions: JSON.stringify(projectVersions),
      }
    )
=======
      `Projects ${JSON.stringify({
        ...projectVersions,
        loaderVersion: opts.loaderVersion,
      })}`,
    ),
>>>>>>> upstream/master
  );

  const mergedComponentDeps: Record<string, string[]> = Object.assign(
    {},
    ...componentDeps,
  );

  const bundleProjects = async () => {
    return await pool.exec("loader-assets", [
      outputBundles,
      mergedComponentDeps,
      componentRefs.flat(),
      exportOpts.platform,
      {
        mode: opts.mode,
        loaderVersion: opts.loaderVersion,
        browserOnly: opts.browserOnly,
      },
    ]);
  };

  const result = await withSpan(
    "loader-bundle",
    async () => {
      if (!opts.fresh) {
        const bundleKey = makeBundleBucketPath({
          projectVersions,
          platform: exportOpts.platform,
          loaderVersion: opts.loaderVersion,
          browserOnly: opts.browserOnly,
          mode: opts.mode,
          exportOpts,
        });
        const { data: bundle, cacheHit: bundleCacheHit } =
          await upsertS3CacheEntry({
            bucket: LOADER_ASSETS_BUCKET,
            key: bundleKey,
            compute: bundleProjects,
            serialize: (obj) => JSON.stringify(obj),
            deserialize: (str) => JSON.parse(str),
          });
        loaderBundleCacheCounter.inc({
          result: bundleCacheHit ? "hit" : "miss",
          source: opts.source,
          kind: opts.kind,
        });
        if (!bundleCacheHit && opts.source === "live") {
          logger.info(
            `Loader bundle cache miss for live request: ${bundleKey}`,
          );
        }
        return withBundleKey(bundle, bundleKey, opts.mode);
      } else {
        return await bundleProjects();
      }
    },
<<<<<<< HEAD
    undefined,
    {
      platform: opts.platform,
      loader_version: opts.loaderVersion,
      browser_only: opts.browserOnly,
      mode: opts.mode,
      project_count: Object.keys(projectVersions).length,
      project_ids: Object.keys(projectVersions),
      projects: Object.entries(projectVersions).map(
        ([id, v]) => `${id}@${v.version}`
      ),
    }
=======
    `Projects ${JSON.stringify({
      ...projectVersions,
      loaderVersion: opts.loaderVersion,
    })}`,
>>>>>>> upstream/master
  );
  return result;
}

export const LOADER_CODEGEN_OPTS_DEFAULTS: ExportOpts = {
  platform: "react",
  lang: "ts",
  relPathFromImplToManagedDir: ".",
  relPathFromManagedToImplDir: ".",
  forceAllProps: false,
  forceRootDisabled: false,
  imageOpts: { scheme: "cdn" },
  stylesOpts: { scheme: "css" },
  codeOpts: { reactRuntime: "classic" },
  fontOpts: { scheme: "none" },
  idFileNames: true,
  codeComponentStubs: true,
  skinnyReactWeb: true,
  importHostFromReactWeb: false,
  skinny: true,
  hostLessComponentsConfig: "package", // Maybe make it configurable
  useComponentSubstitutionApi: false,
  useGlobalVariantsSubstitutionApi: false,
  useCodeComponentHelpersRegistry: false,
  useCustomFunctionsStub: true,
  targetEnv: "loader",
};

<<<<<<< HEAD
// EP: extracted from duplicate inline blocks in genPublishedLoaderCodeBundle
// and genLoaderCodeBundleForProjectVersions.
function makeExportOpts(opts: {
  platform?: string;
  platformOptions: ExportPlatformOptions;
  loaderVersion: number;
  i18nKeyScheme?: LocalizationKeyScheme;
  i18nTagPrefix: string | undefined;
  skipHead?: boolean;
}): ExportOpts {
  return {
    ...LOADER_CODEGEN_OPTS_DEFAULTS,
    platform: (opts.platform ??
      LOADER_CODEGEN_OPTS_DEFAULTS.platform) as ExportOpts["platform"],
    platformOptions: opts.platformOptions,
    useComponentSubstitutionApi: true,
    useGlobalVariantsSubstitutionApi: true,
    useCodeComponentHelpersRegistry: opts.loaderVersion >= 10 ? true : false,
    ...(opts.i18nKeyScheme && {
      localization: {
        keyScheme: opts.i18nKeyScheme ?? "content",
        tagPrefix: opts.i18nTagPrefix,
      },
    }),
    skipHead: opts.skipHead,
  };
}

// EP: fast-path S3 bundle probe. Checks whether the final bundle is already
// cached before doing any dep resolution or DB work. Returns the cached bundle
// (with bundleKey set) on a hit, or null to fall through to the full path.
async function tryGetCachedPublishedBundle(
  projectVersions: Record<string, VersionToSync>,
  opts: {
    platform?: string;
    platformOptions: ExportPlatformOptions;
    loaderVersion: number;
    browserOnly: boolean;
    i18nKeyScheme?: LocalizationKeyScheme;
    i18nTagPrefix: string | undefined;
    skipHead?: boolean;
  }
): Promise<any | null> {
  const earlyExportOpts = makeExportOpts(opts);
  const earlyBundleKey = makeBundleBucketPath({
    projectVersions,
    platform: earlyExportOpts.platform,
    loaderVersion: opts.loaderVersion,
    browserOnly: opts.browserOnly,
    exportOpts: earlyExportOpts,
  });
  const cachedBundle = await tryGetS3CacheEntry({
    bucket: LOADER_ASSETS_BUCKET,
    key: earlyBundleKey,
    deserialize: (str) => JSON.parse(str),
  });
  if (cachedBundle !== null) {
    cachedBundle.bundleKey = earlyBundleKey;
    return cachedBundle;
  }
  return null;
}

=======
/** Indirect dependencies omit page components, so their codegen needs a separate key. */
>>>>>>> upstream/master
function makeCodegenBucketPath(opts: {
  projectId: string;
  version: VersionToSync;
  exportOpts: ExportOpts;
}) {
  const { version } = opts;
  const versionPart = isRevisionToSync(version)
    ? `rev=${version.revisionId}`
    : `v=${version.version}`;
  return `codegen/cb=${LOADER_CACHE_BUST}/pid=${
    opts.projectId
  }/${versionPart}/indirect=${version.indirect}/opts=${makeExportOptsKey(
    opts.exportOpts,
  )}`;
}

const MAX_BUNDLE_KEY_BYTES = 1024;

function makeBundleBucketPath(opts: {
  projectVersions: Record<string, VersionToSync>;
  platform: string;
  loaderVersion: number;
  browserOnly: boolean;
  mode: BundleKeyMode;
  exportOpts: ExportOpts;
}) {
  const projectSpecs = Object.entries(opts.projectVersions)
    .filter(([_, v]) => !v.indirect)
    .map(([p, v]) =>
      isRevisionToSync(v)
        ? makeRevisionSpec(p, v.revisionId)
        : `${p}@${v.version}`,
    );
  const key = formatBundleKey({
    cacheBust: LOADER_CACHE_BUST,
    mode: opts.mode,
    loaderVersion: opts.loaderVersion,
    projectSpecs,
    platform: opts.platform,
    browserOnly: !!opts.browserOnly,
    exportOptsHash: makeExportOptsKey(opts.exportOpts),
  });
  // Revision bundles never expose a chunk key. Keep ordinary keys readable.
  if (
    opts.mode === "development" &&
    Buffer.byteLength(key) > MAX_BUNDLE_KEY_BYTES
  ) {
    return `bundle/mode=development/sha256=${createHash("sha256").update(key).digest("hex")}`;
  }
  return key;
}

type BundleKeyMode = "production" | "development";

interface BundleKeyFields {
  cacheBust: string;
  mode: BundleKeyMode;
  loaderVersion: number;
  projectSpecs: string[];
  platform: string;
  browserOnly: boolean;
  exportOptsHash: string;
}

function formatBundleKey(fields: BundleKeyFields) {
  const projects = [...fields.projectSpecs].sort().join(",");
  const modePart = fields.mode === "production" ? "" : `/mode=${fields.mode}`;
  return `bundle/cb=${fields.cacheBust}${modePart}/loaderVersion=${
    fields.loaderVersion
  }/ps=${projects}/platform=${
    fields.platform
  }/browserOnly=${fields.browserOnly}/opts=${fields.exportOptsHash}`;
}

function parseBundleKey(bundleKey: string) {
  if (Buffer.byteLength(bundleKey) > MAX_BUNDLE_KEY_BYTES) {
    return null;
  }
  const [root, ...segments] = bundleKey.split("/");
  if (root !== "bundle") {
    return null;
  }
  const values = new Map<string, string>();
  for (const segment of segments) {
    const eq = segment.indexOf("=");
    if (eq < 0) {
      return null;
    }
    values.set(segment.slice(0, eq), segment.slice(eq + 1));
  }

  const cacheBust = values.get("cb");
  const mode = values.get("mode") ?? "production";
  const loaderVersion = values.get("loaderVersion");
  const projectSpecs = values.get("ps")?.split(",");
  const platform = values.get("platform");
  const browserOnly = values.get("browserOnly");
  const exportOptsHash = values.get("opts");
  if (
    !cacheBust ||
    !/^(0|[1-9]\d*)$/.test(cacheBust) ||
    (mode !== "production" && mode !== "development") ||
    !loaderVersion ||
    !/^\d+$/.test(loaderVersion) ||
    !projectSpecs ||
    !platform ||
    !["react", "nextjs", "gatsby", "tanstack"].includes(platform) ||
    (browserOnly !== "true" && browserOnly !== "false") ||
    !exportOptsHash ||
    !/^[a-f0-9]{64}$/.test(exportOptsHash)
  ) {
    return null;
  }

  const projectIds = new Set<ProjectId>();
  for (const spec of projectSpecs) {
    const { projectId, version, tag } = parseProjectIdSpec(spec);
    if (
      !/^[\w-]+@[\w.+:-]+$/.test(spec) ||
      (!version && !/^rev:[\w-]+$/.test(tag ?? "")) ||
      projectIds.has(projectId)
    ) {
      return null;
    }
    projectIds.add(projectId);
  }

  const fields: BundleKeyFields = {
    cacheBust,
    mode,
    loaderVersion: Number(loaderVersion),
    projectSpecs,
    platform,
    browserOnly: browserOnly === "true",
    exportOptsHash,
  };
  // Round-trip to reject extra, duplicate, or out-of-order segments.
  return formatBundleKey(fields) === bundleKey ? { mode, projectIds } : null;
}

export function isChunkableBundleKey(bundleKey: string) {
  return parseBundleKey(bundleKey)?.mode === "production";
}

export function extractBundleKeyProjectIds(
  bundleKey: string,
): ProjectId[] | null {
  const key = parseBundleKey(bundleKey);
  return key ? [...key.projectIds] : null;
}

function makeExportOptsKey(opts: ExportOpts) {
  // We use a hash of the json string to avoid blowing the S3 object
  // key length limit of 1024 chars
  const str = JSON.stringify(opts);
  return createHash("sha256").update(str).digest("hex");
}

/** The subset of the loader options that feed into the codegen `ExportOpts`. */
interface ExportOptsInputs {
  platform?: string;
  platformOptions: ExportPlatformOptions;
  loaderVersion: number;
  i18nKeyScheme?: LocalizationKeyScheme;
  i18nTagPrefix: string | undefined;
  skipHead?: boolean;
}

function makeExportOpts(opts: ExportOptsInputs): ExportOpts {
  return {
    ...LOADER_CODEGEN_OPTS_DEFAULTS,
    platform: (opts.platform ??
      LOADER_CODEGEN_OPTS_DEFAULTS.platform) as ExportOpts["platform"],
    platformOptions: opts.platformOptions,
    useComponentSubstitutionApi: true,
    useGlobalVariantsSubstitutionApi: true,
    useCodeComponentHelpersRegistry: opts.loaderVersion >= 10 ? true : false,
    ...(opts.i18nKeyScheme && {
      localization: {
        keyScheme: opts.i18nKeyScheme ?? "content",
        tagPrefix: opts.i18nTagPrefix,
      },
    }),
    skipHead: opts.skipHead,
  };
}

/** The SDK uses bundleKey to request chunks from the public /chunks route. */
function withBundleKey(
  bundle: LoaderBundleOutput,
  bundleKey: string,
  mode: BundleKeyMode,
) {
  if (mode === "production") {
    bundle.bundleKey = bundleKey;
  }
  return bundle;
}

/** Probe pinned versions before resolving dependencies or scheduling codegen. */
async function tryGetCachedBundle(
  opts: ExportOptsInputs & {
    source: "prefill" | "live";
    projectVersions: Record<string, VersionToSync>;
    browserOnly: boolean;
    mode: BundleKeyMode;
    kind: LoaderCacheKind;
  },
): Promise<LoaderBundleOutput | null> {
  const exportOpts = makeExportOpts(opts);
  const bundleKey = makeBundleBucketPath({
    projectVersions: opts.projectVersions,
    platform: exportOpts.platform,
    loaderVersion: opts.loaderVersion,
    browserOnly: opts.browserOnly,
    mode: opts.mode,
    exportOpts,
  });
  const cached = await withSpan("loader-bundle-cache-probe", async () =>
    tryGetS3CacheEntry<LoaderBundleOutput>({
      bucket: LOADER_ASSETS_BUCKET,
      key: bundleKey,
      deserialize: (str) => JSON.parse(str),
    }),
  );
  if (!cached) {
    // Leave the miss to be counted by the upsertS3CacheEntry call downstream,
    // which probes the same key again before computing.
    return null;
  }
  loaderBundleCacheCounter.inc({
    result: "hit",
    source: opts.source,
    kind: opts.kind,
  });
  return withBundleKey(cached, bundleKey, opts.mode);
}

export const _testonly = {
  makeBundleBucketPath,
  makeCodegenBucketPath,
  makeExportOpts,
};
