#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { importer } from '@dbml/core';
import { generatorHandler } from '@prisma/generator-helper';

const cjsRequire = createRequire(
  typeof __filename === 'string' ? __filename : process.argv[1]
);

type DbmlImportFormat = Parameters<typeof importer.import>[1];

interface ResolvedPrisma {
  entrypoint: string;
  majorVersion: number | null;
}

interface ResolvedDatabaseConfig {
  dialect: DbmlImportFormat;
  databaseType: string;
}

function resolveDatabaseConfig(params: {
  rawDatabaseType: unknown;
  rawDialect: unknown;
}): ResolvedDatabaseConfig {
  const fromType =
    typeof params.rawDatabaseType === 'string'
      ? params.rawDatabaseType.trim()
      : '';
  const fromDialect =
    typeof params.rawDialect === 'string'
      ? params.rawDialect.replace(/^--/, '').trim()
      : '';

  const normalizedKey = (fromType || fromDialect || 'PostgreSQL').toLowerCase();

  switch (normalizedKey) {
    case 'postgresql':
    case 'postgres':
    case 'pg':
      return {
        dialect: 'postgres',
        databaseType: fromType || 'PostgreSQL',
      };

    case 'postgreslegacy':
    case 'postgres_legacy':
    case 'postgres-legacy':
      return {
        dialect: 'postgresLegacy',
        databaseType: fromType || 'PostgreSQL',
      };

    case 'mysql':
    case 'mariadb':
      return {
        dialect: 'mysql',
        databaseType: fromType || 'MySQL',
      };

    case 'mssql':
    case 'sqlserver':
    case 'sql server':
    case 'tsql':
      return {
        dialect: 'mssql',
        databaseType: fromType || 'SQL Server',
      };

    case 'mssqllegacy':
    case 'mssql_legacy':
    case 'mssql-legacy':
    case 'sqlserverlegacy':
    case 'sql server legacy':
      return {
        dialect: 'mssqlLegacy',
        databaseType: fromType || 'SQL Server',
      };

    default:
      throw new Error(
        `Valore non supportato per projectDatabaseType/dialect: "${fromType || fromDialect}". Usa ad esempio PostgreSQL, MySQL o SQL Server.`
      );
  }
}

function escapeDbmlSingleQuoted(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function extractEmbeddedHash(filePath: string): string {
  if (!fs.existsSync(filePath)) return '';
  const head = fs.readFileSync(filePath, 'utf8').slice(0, 1024);
  const match = head.match(/^\/\/\s*SHA256:\s*([a-f0-9]{64})\s*$/m);
  return match ? match[1] : '';
}

function buildDbmlHeader(params: {
  projectName: string;
  databaseType: string;
  note?: string;
  contentHash: string;
}): string {
  const safeProjectName = params.projectName
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .trim();
  const dbType = escapeDbmlSingleQuoted(params.databaseType.trim());
  const noteText = escapeDbmlSingleQuoted(params.note ?? '');

  const lines = [
    '//// ------------------------------------------------------',
    '//// THIS FILE WAS AUTOMATICALLY GENERATED (DO NOT MODIFY)',
    '//// ------------------------------------------------------',
    `// SHA256: ${params.contentHash}`,
    '',
  ];

  if (safeProjectName.length > 0) {
    lines.push(
      `Project "${safeProjectName}" {`,
      `  database_type: '${dbType}'`,
      `  Note: '${noteText}'`,
      '}',
      ''
    );
  }

  return lines.join('\n');
}

function resolvePrisma(): ResolvedPrisma {
  const prismaPkgJsonPath = cjsRequire.resolve('prisma/package.json', {
    paths: [process.cwd(), __dirname],
  });
  const prismaPkgDir = path.dirname(prismaPkgJsonPath);
  const prismaPkg = cjsRequire(prismaPkgJsonPath) as {
    version?: string;
    bin?: string | Record<string, string>;
  };

  const majorMatch = prismaPkg.version?.match(/^(\d+)/);
  const majorVersion = majorMatch ? Number.parseInt(majorMatch[1], 10) : null;

  let entrypoint: string;
  if (typeof prismaPkg.bin === 'string') {
    entrypoint = path.resolve(prismaPkgDir, prismaPkg.bin);
  } else if (prismaPkg.bin?.prisma) {
    entrypoint = path.resolve(prismaPkgDir, prismaPkg.bin.prisma);
  } else {
    entrypoint = path.join(prismaPkgDir, 'build', 'index.js');
  }

  return { entrypoint, majorVersion };
}

function runPrismaMigrateDiff(
  prisma: ResolvedPrisma,
  schemaTarget: string
): string {
  const primaryFlag =
    prisma.majorVersion !== null && prisma.majorVersion >= 7
      ? '--to-schema'
      : '--to-schema-datamodel';
  const fallbackFlag =
    primaryFlag === '--to-schema' ? '--to-schema-datamodel' : '--to-schema';

  const baseArgs = [prisma.entrypoint, 'migrate', 'diff', '--from-empty'];

  try {
    return execFileSync(
      process.execPath,
      [...baseArgs, primaryFlag, schemaTarget, '--script'],
      { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
    );
  } catch {
    return execFileSync(
      process.execPath,
      [...baseArgs, fallbackFlag, schemaTarget, '--script'],
      { encoding: 'utf8' }
    );
  }
}

function updateHashWithSchemaPath(hash: ReturnType<typeof createHash>, targetPath: string): void {
  function walk(current: string) {
    const stat = fs.statSync(current);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(current).sort()) {
        walk(path.join(current, entry));
      }
    } else if (stat.isFile() && current.endsWith('.prisma')) {
      hash.update('schema-file:');
      hash.update(path.relative(targetPath, current));
      hash.update('\0');
      hash.update(fs.readFileSync(current));
      hash.update('\0');
    }
  }

  walk(targetPath);
}

function computeGeneratorDigest(params: {
  schemaTarget: string;
  projectName: string;
  projectDatabaseType: string;
  databaseType: string;
  projectNote: string;
  dialect: DbmlImportFormat;
}): string {
  const hash = createHash('sha256');

  updateHashWithSchemaPath(hash, params.schemaTarget);

  hash.update(
    JSON.stringify({
      projectName: params.projectName,
      projectDatabaseType: params.projectDatabaseType,
      databaseType: params.databaseType,
      projectNote: params.projectNote,
      dialect: params.dialect,
    })
  );

  return hash.digest('hex');
}

generatorHandler({
  onManifest() {
    return {
      defaultOutput: './dbml',
      prettyName: 'DBML Schema (via @dbml/core)',
    };
  },
  async onGenerate(options) {
    if (process.env.SKIP_DBML_GENERATOR === 'true') {
      return;
    }

    const schemaPath = options.schemaPath;
    const outputDir = options.generator.output?.value ?? './dbml';
    const fileName = String(options.generator.config?.fileName ?? 'schema.dbml');
    const force =
      options.generator.config?.force === 'true' ||
      process.env.FORCE_DBML_GENERATOR === 'true';

    const rawProjectDatabaseType =
      typeof options.generator.config?.projectDatabaseType === 'string'
        ? options.generator.config.projectDatabaseType.trim()
        : '';

    const { dialect, databaseType } = resolveDatabaseConfig({
      rawDatabaseType: rawProjectDatabaseType,
      rawDialect: options.generator.config?.dialect,
    });

    const rawProjectName = options.generator.config?.projectName;
    const inferredProjectName = path.basename(
      path.resolve(path.dirname(schemaPath), '..')
    );
    const projectName =
      typeof rawProjectName === 'string' && rawProjectName.trim().length > 0
        ? rawProjectName.trim()
        : inferredProjectName;

    const rawNote = options.generator.config?.projectNote;
    const projectNote = typeof rawNote === 'string' ? rawNote : '';

    fs.mkdirSync(outputDir, { recursive: true });

    const outDbml = path.join(outputDir, fileName);

    const schemaFolder = path.join(path.dirname(schemaPath), 'schema');
    const schemaTarget = fs.existsSync(schemaFolder) ? schemaFolder : schemaPath;

    const currentHash = computeGeneratorDigest({
      schemaTarget,
      projectName,
      projectDatabaseType: rawProjectDatabaseType,
      databaseType,
      projectNote,
      dialect,
    });
    const previousHash = extractEmbeddedHash(outDbml);

    if (
      !force &&
      fs.existsSync(outDbml) &&
      fs.statSync(outDbml).size > 0 &&
      currentHash === previousHash
    ) {
      return;
    }

    const prisma = resolvePrisma();
    const sql = runPrismaMigrateDiff(prisma, schemaTarget);
    const dbml = importer.import(sql, dialect);
    const header = buildDbmlHeader({
      projectName,
      databaseType,
      note: projectNote,
      contentHash: currentHash,
    });
    const finalDbml = `${header}${dbml}`;

    fs.writeFileSync(outDbml, finalDbml, 'utf8');
  },
});