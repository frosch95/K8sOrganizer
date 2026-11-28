/** ConfigMap data form helpers — shared generic logic lives in keyvalue.ts. */
export {
  type DataEntry,
  dataToEntries,
  type EntryError,
  entriesToData,
  KEY_RE as CONFIGMAP_KEY_RE,
  validateEntries,
} from './keyvalue'
