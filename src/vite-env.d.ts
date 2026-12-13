/// <reference types="vite/client" />

declare module 'mammoth/mammoth.browser' {
  interface MammothResult {
    value: string
    messages: unknown[]
  }
  const mammoth: {
    extractRawText(input: { arrayBuffer: ArrayBuffer }): Promise<MammothResult>
  }
  export default mammoth
}
