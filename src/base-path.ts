export const BASE_PATH = "/mailbox"

export function appPath(routePath: string) {
  return `${BASE_PATH}${routePath}`
}
