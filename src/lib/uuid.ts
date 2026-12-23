/** A random (v4) UUID. The phone's JavaScript engine has no `crypto.randomUUID`; this only has to be unique, not secret. */
export const uuid = (): string =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
    .replace(/[xy]/g, (c) => {
      const r = Math.floor(Math.random() * 16)
      return (c === 'x' ? r : (r & 3) | 8).toString(16)
    })
    .toUpperCase()
