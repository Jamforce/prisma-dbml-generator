<h1 align="center">prisma-dbml-generator</h1>

Offline Prisma generator that converts Prisma schemas into DBML using `prisma migrate diff` and `@dbml/core` in memory.
Use [dbdiagram.io](https://dbdiagram.io/home) to visualize your `dbml` files as Entity-Relationship Diagram:

![DB Diagram](https://raw.githubusercontent.com/notiz-dev/prisma-dbml-generator/main/dbdiagram.png)

## Features

- **Offline conversion:** runs `prisma migrate diff --from-empty` and imports SQL via `@dbml/core` (`importer.import`) without writing temporary SQL files.
- **Prisma compatibility:** supports Prisma 5.x, 6.x, and 7+ (`--to-schema-datamodel` / `--to-schema`) and multi-file schemas (`prisma/schema`).
- **Project metadata header:** generates the `Project` block with `database_type` and `Note`.
- **Incremental caching via comment digest:** embeds `// SHA256: <digest>` in the generated `.dbml` header covering `.prisma` files and generator configuration options, skipping redundant regeneration unless forced.

## Installation

Install the package in your project (alongside `prisma`):

```bash
npm install -D @jamforce/prisma-dbml-generator
```

## Usage in `schema.prisma`

Add the generator block to your `schema.prisma` file:

```prisma
generator dbml {
  provider            = "prisma-dbml-generator"
  output              = "../dbml"
  fileName            = "schema.dbml"
  projectName         = "My Project"
  projectDatabaseType = "PostgreSQL"
  projectNote         = ""
}
```

Then run:

```bash
npx prisma generate
```

## Configuration Options

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `output` | `string` | `"./dbml"` | Output directory relative to the schema location. |
| `fileName` | `string` | `"schema.dbml"` | Output DBML file name inside `output`. |
| `projectName` | `string` | Parent folder name | Name used in the `Project "<name>"` DBML header block. |
| `projectDatabaseType` | `string` | `"PostgreSQL"` | Database type written in `database_type` and mapped to the `@dbml/core` import dialect (`PostgreSQL`, `MySQL`, `SQL Server`, etc.). |
| `projectNote` | `string` | `""` | Note written in the `Note: '...'` field of the `Project` block. |
| `force` | `"true" \| "false"` | `"false"` | Forces regeneration even when the embedded SHA-256 digest matches. |

## Environment Variables

- `FORCE_DBML_GENERATOR=true`: forces regeneration on the next `prisma generate` run.
- `SKIP_DBML_GENERATOR=true`: skips DBML generation completely.

## License

MIT
