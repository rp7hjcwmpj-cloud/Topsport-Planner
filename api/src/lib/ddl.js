// Maakt CREATE TABLE-statements uit schema.js, voor Azure SQL of SQLite.
import { TABLES, INDEXES, pkOf, uniquesOf } from './schema.js'

const MSSQL_TYPES = {
  uuid: () => 'uniqueidentifier',
  text: (c) => `nvarchar(${c.len ?? 400})`,
  long: () => 'nvarchar(max)',
  int: () => 'int',
  num: () => 'decimal(6,2)',
  bool: () => 'bit',
  date: () => 'date',
  time: () => 'time(0)',
  ts: () => 'datetimeoffset(3)',
  json: () => 'nvarchar(max)',
  bin: () => 'varbinary(max)',
}
const SQLITE_TYPES = {
  uuid: 'TEXT', text: 'TEXT', long: 'TEXT', int: 'INTEGER', num: 'REAL', bool: 'INTEGER',
  date: 'TEXT', time: 'TEXT', ts: 'TEXT', json: 'TEXT', bin: 'BLOB',
}

function defaultSql(c, dialect) {
  if (c.def === undefined) return ''
  if (c.def === 'uuid') return dialect === 'mssql' ? ' DEFAULT NEWID()' : ''   // in SQLite zet de API de id
  if (c.def === 'now') return dialect === 'mssql' ? ' DEFAULT SYSDATETIMEOFFSET()' : " DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))"
  if (typeof c.def === 'boolean') return ` DEFAULT ${c.def ? 1 : 0}`
  if (typeof c.def === 'number') return ` DEFAULT ${c.def}`
  const lit = `'${String(c.def).replace(/'/g, "''")}'`
  return dialect === 'mssql' ? ` DEFAULT N${lit}` : ` DEFAULT ${lit}`
}

export function ddl(dialect) {
  const q = dialect === 'mssql' ? (s) => `[${s}]` : (s) => `"${s}"`
  const out = []
  const order = tableOrder()
  for (const name of order) {
    const t = TABLES[name]
    const lines = []
    for (const [col, c] of Object.entries(t.cols)) {
      const type = dialect === 'mssql' ? MSSQL_TYPES[c.type](c) : SQLITE_TYPES[c.type]
      const nn = c.req || c.pk ? ' NOT NULL' : ' NULL'
      lines.push(`  ${q(col)} ${type}${nn}${defaultSql(c, dialect)}`)
    }
    const pk = pkOf(name)
    lines.push(`  CONSTRAINT ${q(`pk_${name}`)} PRIMARY KEY (${pk.map(q).join(', ')})`)
    for (const [uname, cols] of Object.entries(uniquesOf(name))) {
      lines.push(`  CONSTRAINT ${q(uname)} UNIQUE (${cols.map(q).join(', ')})`)
    }
    // Foreign keys zonder cascade: de API ruimt afhankelijke rijen zelf op
    // (SQL Server staat meerdere cascade-paden niet toe).
    for (const [col, c] of Object.entries(t.cols)) {
      if (!c.ref) continue
      const refPk = pkOf(c.ref)[0]
      lines.push(`  CONSTRAINT ${q(`fk_${name}_${col}`)} FOREIGN KEY (${q(col)}) REFERENCES ${q(c.ref)} (${q(refPk)})`)
    }
    if (dialect === 'mssql') {
      out.push(`IF OBJECT_ID(N'dbo.${name}', N'U') IS NULL\nCREATE TABLE ${q(name)} (\n${lines.join(',\n')}\n);`)
    } else {
      out.push(`CREATE TABLE IF NOT EXISTS ${q(name)} (\n${lines.join(',\n')}\n);`)
    }
  }
  // Kolommen die later aan het schema zijn toegevoegd, ook in bestaande tabellen
  if (dialect === 'mssql') {
    for (const name of order) {
      for (const [col, c] of Object.entries(TABLES[name].cols)) {
        if (c.pk) continue
        out.push(`IF COL_LENGTH(N'dbo.${name}', N'${col}') IS NULL\nALTER TABLE ${q(name)} ADD ${kolomToevoeging(col, c, 'mssql')};`)
      }
    }
  }
  for (const [table, cols] of INDEXES) {
    const iname = `ix_${table}_${cols.join('_')}`
    if (dialect === 'mssql') {
      out.push(`IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'${iname}')\nCREATE INDEX ${q(iname)} ON ${q(table)} (${cols.map(q).join(', ')});`)
    } else {
      out.push(`CREATE INDEX IF NOT EXISTS ${q(iname)} ON ${q(table)} (${cols.map(q).join(', ')});`)
    }
  }
  return out
}

// Tabellen in een volgorde waarin elke verwezen tabel eerder komt
export function tableOrder() {
  const done = [], seen = new Set()
  const visit = (n) => {
    if (seen.has(n)) return
    seen.add(n)
    for (const c of Object.values(TABLES[n].cols)) if (c.ref && c.ref !== n) visit(c.ref)
    done.push(n)
  }
  Object.keys(TABLES).forEach(visit)
  return done
}

// Volgorde waarin tabellen geleegd kunnen worden (kinderen eerst)
export function dropOrder() {
  return tableOrder().reverse()
}

// Kolomdefinitie voor ALTER TABLE ... ADD. NOT NULL alleen met een vaste
// standaardwaarde (anders kan het niet in een tabel met rijen).
function kolomToevoeging(col, c, dialect) {
  const q = dialect === 'mssql' ? `[${col}]` : `"${col}"`
  const type = dialect === 'mssql' ? MSSQL_TYPES[c.type](c) : SQLITE_TYPES[c.type]
  const vast = c.def !== undefined && c.def !== 'uuid' && !(dialect === 'sqlite' && c.def === 'now')
  return `${q} ${type}${(c.req && vast) ? ' NOT NULL' : ' NULL'}${vast ? defaultSql(c, dialect) : ''}`
}

// SQLite: ALTER-statements voor kolommen die in een bestaande tabel ontbreken
export function sqliteOntbrekendeKolommen(table, bestaand) {
  const t = TABLES[table]
  if (!t) return []
  const heeft = new Set(bestaand.map(k => String(k).toLowerCase()))
  return Object.entries(t.cols)
    .filter(([col, c]) => !c.pk && !heeft.has(col.toLowerCase()))
    .map(([col, c]) => `ALTER TABLE "${table}" ADD COLUMN ${kolomToevoeging(col, c, 'sqlite')};`)
}
export const tabelNamen = () => Object.keys(TABLES)
