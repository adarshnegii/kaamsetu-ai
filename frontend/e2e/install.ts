import type { Page } from '@playwright/test'
import { DemoWorld } from './demo-world'

export async function installDemoApi(page: Page, world: DemoWorld): Promise<void> {
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/.*\/api\/v1/, '') || '/'
    let body: unknown = null
    if (request.method() !== 'GET' && request.postData()) {
      body = JSON.parse(request.postData() ?? 'null') as unknown
    }
    const result = world.handle(request.method(), path, request.headers(), body, url.searchParams)
    await route.fulfill({
      status: result.status,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: JSON.stringify(result.body),
    })
  })
}
