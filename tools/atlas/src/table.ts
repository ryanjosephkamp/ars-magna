/** Columns to a Parquet file: Zstandard, and one row group per 200,000 rows so that a part can be read alone. */
import { constants, zstdCompressSync } from 'node:zlib';
import { ByteWriter, parquetWrite } from 'hyparquet-writer';
import type { SchemaElement } from 'hyparquet';

type Kind = 'string' | 'int32' | 'int64' | 'bool' | 'float' | 'strings';
export type Column = { readonly name: string; readonly kind: Kind; readonly data: ArrayLike<unknown>; readonly nullable?: boolean };

function elements({ name, kind, nullable }: Column): SchemaElement[] {
  const repetition_type = nullable ? 'OPTIONAL' : 'REQUIRED';
  switch (kind) {
    case 'string':
      return [{ name, type: 'BYTE_ARRAY', converted_type: 'UTF8', logical_type: { type: 'STRING' }, repetition_type }];
    case 'int32':
      return [{ name, type: 'INT32', repetition_type }];
    case 'int64':
      return [{ name, type: 'INT64', repetition_type }];
    case 'bool':
      return [{ name, type: 'BOOLEAN', repetition_type }];
    case 'float':
      return [{ name, type: 'FLOAT', repetition_type }];
    case 'strings':
      return [
        { name, num_children: 1, converted_type: 'LIST', logical_type: { type: 'LIST' }, repetition_type },
        { name: 'list', num_children: 1, repetition_type: 'REPEATED' },
        { name: 'element', type: 'BYTE_ARRAY', converted_type: 'UTF8', logical_type: { type: 'STRING' }, repetition_type: 'REQUIRED' },
      ];
  }
}

export function parquet(columns: readonly Column[], about: Readonly<Record<string, string>>): Uint8Array {
  const writer = new ByteWriter();
  parquetWrite({
    writer,
    schema: [{ name: 'root', num_children: columns.length }, ...columns.flatMap(elements)],
    columnData: columns.map(({ name, data }) => ({ name, data: Array.isArray(data) ? data : Array.from(data) })),
    codec: 'ZSTD',
    compressors: { ZSTD: (bytes: Uint8Array) => new Uint8Array(zstdCompressSync(bytes, { params: { [constants.ZSTD_c_compressionLevel]: 12 } })) },
    rowGroupSize: 200_000,
    kvMetadata: Object.entries(about).map(([key, value]) => ({ key, value })),
    createdBy: 'ars-magna atlas',
  });
  return new Uint8Array(writer.getBuffer());
}
