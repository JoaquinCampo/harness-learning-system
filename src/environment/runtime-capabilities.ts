import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  openSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

export const CAPABILITY_IDS = [
  "runtime.node-version",
  "sqlite.database-sync",
  "sqlite.constructor-options",
  "sqlite.prepared-statements",
  "sqlite.transactions",
  "sqlite.foreign-keys",
  "sqlite.trusted-schema",
  "sqlite.wal",
  "sqlite.busy-timeout",
  "sqlite.integrity-check",
  "sqlite.backup",
  "filesystem.lstat-realpath",
  "filesystem.no-follow",
  "filesystem.exclusive-create",
  "filesystem.opened-object-validation",
  "filesystem.atomic-rename",
  "filesystem.hard-link-detection",
  "filesystem.file-fsync",
  "filesystem.directory-fsync",
  "process.current-pid",
  "process.fixed-argv-inspection",
] as const;

export type CapabilityId = (typeof CAPABILITY_IDS)[number];

export interface CapabilityResult {
  readonly id: CapabilityId;
  readonly available: boolean;
  readonly reason?: "probe-failed" | "unsupported-node-version";
}

export interface RuntimeCapabilityReport {
  readonly state: "healthy" | "unavailable";
  readonly nodeVersion: string;
  readonly checkedAt: string;
  readonly results: readonly CapabilityResult[];
}

export type CapabilityProbeOverride = () => void | Promise<void>;

export interface RuntimeCapabilityProbeOptions {
  readonly nodeVersion?: string;
  readonly now?: () => Date;
  readonly overrides?: Partial<Record<CapabilityId, CapabilityProbeOverride>>;
}

interface SqliteModule {
  readonly DatabaseSync: typeof DatabaseSyncType;
  readonly backup: (source: DatabaseSyncType, path: string) => Promise<number>;
}

interface ProbeDefinition {
  readonly id: CapabilityId;
  readonly run: CapabilityProbeOverride;
}

/** Returns true only for a stable architecture-locked Node 26 release. */
export function isSupportedNodeVersion(version: string): boolean {
  return /^26\.\d+\.\d+(?:\+[0-9A-Za-z.-]+)?$/u.test(version);
}

/** Validates fixed-shape macOS ps output for the current PID, start discriminator, and executable. */
export function isValidProcessInspection(
  output: string,
  expectedPid: number,
  expectedExecutable: string,
): boolean {
  const [reportedPid, weekday, month, day, time, year, executable] = output.trim().split(/\s+/u);
  return (
    reportedPid === String(expectedPid) &&
    weekday !== undefined &&
    month !== undefined &&
    day !== undefined &&
    time !== undefined &&
    year !== undefined &&
    executable === expectedExecutable
  );
}

/** Loads node:sqlite lazily so a missing module becomes an unavailable report, not a loader crash. */
async function loadSqlite(): Promise<SqliteModule> {
  const sqlite = await import("node:sqlite");
  assertCondition(typeof sqlite.DatabaseSync === "function");
  assertCondition(typeof sqlite.backup === "function");
  return sqlite;
}

/** Throws a bounded probe failure when a required condition is false. */
function assertCondition(condition: unknown): asserts condition {
  if (!condition) {
    throw new Error("capability probe failed");
  }
}

/** Opens a temporary database, runs one probe, and always closes the handle. */
async function withDatabase(
  path: string,
  operation: (database: DatabaseSyncType, sqlite: SqliteModule) => void | Promise<void>,
): Promise<void> {
  const sqlite = await loadSqlite();
  const database = new sqlite.DatabaseSync(path);
  try {
    await operation(database, sqlite);
  } finally {
    database.close();
  }
}

/** Reads a numeric SQLite pragma from a one-row result object. */
function readNumericPragma(database: DatabaseSyncType, pragma: string): number {
  const row = database.prepare(`PRAGMA ${pragma}`).get();
  assertCondition(row !== undefined);
  const value = Object.values(row)[0];
  assertCondition(typeof value === "number");
  return value;
}

/** Builds the real, behavior-based probes required by the locked P1 architecture. */
function createProbeDefinitions(root: string, nodeVersion: string): readonly ProbeDefinition[] {
  return [
    {
      id: "runtime.node-version",
      run: () => assertCondition(isSupportedNodeVersion(nodeVersion)),
    },
    {
      id: "sqlite.database-sync",
      run: async () => {
        const sqlite = await loadSqlite();
        const database = new sqlite.DatabaseSync(":memory:");
        database.close();
      },
    },
    {
      id: "sqlite.constructor-options",
      run: async () => {
        const sqlite = await loadSqlite();
        const database = new sqlite.DatabaseSync(join(root, "constructor.sqlite"), {
          open: false,
          readOnly: false,
          enableForeignKeyConstraints: true,
          enableDoubleQuotedStringLiterals: false,
          allowExtension: false,
          timeout: 25,
          readBigInts: false,
          returnArrays: false,
          allowBareNamedParameters: false,
          allowUnknownNamedParameters: false,
          defensive: true,
        });
        database.open();
        database.close();
      },
    },
    {
      id: "sqlite.prepared-statements",
      run: () =>
        withDatabase(":memory:", (database) => {
          database.exec("CREATE TABLE probe (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
          const insert = database.prepare("INSERT INTO probe (value) VALUES (?)");
          insert.run("one");
          insert.run("two");
          assertCondition(
            database.prepare("SELECT value FROM probe WHERE id = ?").get(1)?.value === "one",
          );
          assertCondition(
            database.prepare("SELECT value FROM probe ORDER BY id").all().length === 2,
          );
          assertCondition(
            [...database.prepare("SELECT value FROM probe ORDER BY id").iterate()].length === 2,
          );
        }),
    },
    {
      id: "sqlite.transactions",
      run: () =>
        withDatabase(":memory:", (database) => {
          database.exec("CREATE TABLE probe (value INTEGER NOT NULL)");
          database.exec("BEGIN; INSERT INTO probe VALUES (1); ROLLBACK");
          assertCondition(
            database.prepare("SELECT count(*) AS count FROM probe").get()?.count === 0,
          );
          database.exec("BEGIN; INSERT INTO probe VALUES (2); COMMIT");
          assertCondition(
            database.prepare("SELECT count(*) AS count FROM probe").get()?.count === 1,
          );
        }),
    },
    {
      id: "sqlite.foreign-keys",
      run: () =>
        withDatabase(":memory:", (database) => {
          database.exec(
            "PRAGMA foreign_keys=ON; CREATE TABLE parent (id INTEGER PRIMARY KEY); CREATE TABLE child (parent_id INTEGER REFERENCES parent(id))",
          );
          assertCondition(readNumericPragma(database, "foreign_keys") === 1);
          let rejected = false;
          try {
            database.exec("INSERT INTO child VALUES (99)");
          } catch {
            rejected = true;
          }
          assertCondition(rejected);
        }),
    },
    {
      id: "sqlite.trusted-schema",
      run: () =>
        withDatabase(":memory:", (database) => {
          database.exec("PRAGMA trusted_schema=OFF");
          assertCondition(readNumericPragma(database, "trusted_schema") === 0);
        }),
    },
    {
      id: "sqlite.wal",
      run: () =>
        withDatabase(join(root, "wal.sqlite"), (database) => {
          const row = database.prepare("PRAGMA journal_mode=WAL").get();
          assertCondition(String(Object.values(row ?? {})[0]).toLowerCase() === "wal");
        }),
    },
    {
      id: "sqlite.busy-timeout",
      run: async () => {
        const sqlite = await loadSqlite();
        const database = new sqlite.DatabaseSync(":memory:", { timeout: 25 });
        try {
          assertCondition(readNumericPragma(database, "busy_timeout") === 25);
        } finally {
          database.close();
        }
      },
    },
    {
      id: "sqlite.integrity-check",
      run: () =>
        withDatabase(":memory:", (database) => {
          const row = database.prepare("PRAGMA integrity_check").get();
          assertCondition(String(Object.values(row ?? {})[0]).toLowerCase() === "ok");
        }),
    },
    {
      id: "sqlite.backup",
      run: () =>
        withDatabase(join(root, "backup-source.sqlite"), async (database, sqlite) => {
          database.exec("CREATE TABLE probe (value TEXT); INSERT INTO probe VALUES ('ok')");
          const backupPath = join(root, "backup-target.sqlite");
          const pages = await sqlite.backup(database, backupPath);
          assertCondition(pages >= 0);
          await withDatabase(backupPath, (backupDatabase) => {
            assertCondition(
              backupDatabase.prepare("SELECT value FROM probe").get()?.value === "ok",
            );
          });
        }),
    },
    {
      id: "filesystem.lstat-realpath",
      run: () => {
        const path = join(root, "lstat-file");
        writeFileSync(path, "probe", { mode: 0o600 });
        assertCondition(lstatSync(path).isFile());
        assertCondition(lstatSync(realpathSync(path)).isFile());
      },
    },
    {
      id: "filesystem.no-follow",
      run: () => {
        assertCondition(typeof constants.O_NOFOLLOW === "number");
        const target = join(root, "nofollow-target");
        const link = join(root, "nofollow-link");
        writeFileSync(target, "probe", { mode: 0o600 });
        symlinkSync(target, link);
        let rejected = false;
        try {
          const descriptor = openSync(link, constants.O_RDONLY | constants.O_NOFOLLOW);
          closeSync(descriptor);
        } catch {
          rejected = true;
        }
        assertCondition(rejected);
      },
    },
    {
      id: "filesystem.exclusive-create",
      run: () => {
        const path = join(root, "exclusive-file");
        const descriptor = openSync(
          path,
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
          0o600,
        );
        closeSync(descriptor);
        let rejected = false;
        try {
          const duplicate = openSync(
            path,
            constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
            0o600,
          );
          closeSync(duplicate);
        } catch {
          rejected = true;
        }
        assertCondition(rejected);
      },
    },
    {
      id: "filesystem.opened-object-validation",
      run: () => {
        assertCondition(typeof process.getuid === "function");
        const path = join(root, "validated-file");
        const descriptor = openSync(
          path,
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
          0o600,
        );
        try {
          const stats = fstatSync(descriptor);
          assertCondition(stats.isFile());
          assertCondition(stats.uid === process.getuid());
          assertCondition((stats.mode & 0o777) === 0o600);
          assertCondition(stats.nlink === 1);
          assertCondition(stats.dev > 0 && stats.ino > 0);

          const originalPath = join(root, "validated-original");
          renameSync(path, originalPath);
          writeFileSync(path, "replacement", { mode: 0o600 });
          const originalStats = lstatSync(originalPath);
          const replacementStats = lstatSync(path);
          assertCondition(originalStats.dev === stats.dev && originalStats.ino === stats.ino);
          assertCondition(replacementStats.dev !== stats.dev || replacementStats.ino !== stats.ino);
        } finally {
          closeSync(descriptor);
        }
      },
    },
    {
      id: "filesystem.atomic-rename",
      run: () => {
        const source = join(root, "rename-source");
        const destination = join(root, "rename-destination");
        writeFileSync(source, "probe", { mode: 0o600 });
        renameSync(source, destination);
        assertCondition(lstatSync(destination).isFile());
      },
    },
    {
      id: "filesystem.hard-link-detection",
      run: () => {
        const source = join(root, "hard-link-source");
        const linked = join(root, "hard-link-target");
        writeFileSync(source, "probe", { mode: 0o600 });
        linkSync(source, linked);
        assertCondition(lstatSync(source).nlink === 2);
      },
    },
    {
      id: "filesystem.file-fsync",
      run: () => {
        const path = join(root, "fsync-file");
        const descriptor = openSync(
          path,
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
          0o600,
        );
        try {
          fsyncSync(descriptor);
        } finally {
          closeSync(descriptor);
        }
      },
    },
    {
      id: "filesystem.directory-fsync",
      run: () => {
        assertCondition(typeof constants.O_DIRECTORY === "number");
        const descriptor = openSync(root, constants.O_RDONLY | constants.O_DIRECTORY);
        try {
          fsyncSync(descriptor);
        } finally {
          closeSync(descriptor);
        }
      },
    },
    {
      id: "process.current-pid",
      run: () => {
        process.kill(process.pid, 0);
      },
    },
    {
      id: "process.fixed-argv-inspection",
      run: () => {
        const result = spawnSync(
          "/bin/ps",
          ["-p", String(process.pid), "-o", "pid=,lstart=,command="],
          {
            shell: false,
            encoding: "utf8",
            timeout: 2_000,
          },
        );
        assertCondition(result.status === 0 && result.error === undefined);
        assertCondition(isValidProcessInspection(result.stdout, process.pid, process.title));
      },
    },
  ];
}

/** Runs every locked capability probe and converts all failures into an inert availability report. */
export async function probeRuntimeCapabilities(
  options: RuntimeCapabilityProbeOptions = {},
): Promise<RuntimeCapabilityReport> {
  const nodeVersion = options.nodeVersion ?? process.versions.node;
  const root = mkdtempSync(join(tmpdir(), "pi-hls-capabilities-"));
  const results: CapabilityResult[] = [];

  try {
    for (const definition of createProbeDefinitions(root, nodeVersion)) {
      const run = options.overrides?.[definition.id] ?? definition.run;
      try {
        await run();
        results.push(Object.freeze({ id: definition.id, available: true }));
      } catch {
        const reason =
          definition.id === "runtime.node-version" ? "unsupported-node-version" : "probe-failed";
        results.push(Object.freeze({ id: definition.id, available: false, reason }));
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const frozenResults = Object.freeze([...results]);
  return Object.freeze({
    state: frozenResults.every((result) => result.available) ? "healthy" : "unavailable",
    nodeVersion,
    checkedAt: (options.now ?? (() => new Date()))().toISOString(),
    results: frozenResults,
  });
}
