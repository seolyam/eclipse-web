// What changed in each public overlay release, newest first, for /changelog. The words
// are Kira's release notes, in src/i18n/messages (changelog.releases.<key>); this says
// which version they belong to and how many points each section has.

export const CHANGELOG = [
  {
    version: "2.0.0",
    key: "v200",
    sections: [["stability", 4], ["helms", 1], ["studio", 2]],
  },
  {
    version: "1.1.0",
    key: "v110",
    sections: [["general", 3], ["ui", 7], ["studio", 4], ["combat", 3], ["races", 3], ["content", 3]],
  },
] as const;
