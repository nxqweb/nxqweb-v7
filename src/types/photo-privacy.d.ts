declare module "*/photo-privacy.mjs" {
  export function photoKind(bytes: Uint8Array): string | null;
  export function removePhotoDetails(bytes: Uint8Array): { kind: string; bytes: Uint8Array<ArrayBuffer>; changed: boolean; location: boolean; dropped: Uint8Array[] } | null;
}
