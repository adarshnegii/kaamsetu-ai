import { expect, test } from '@playwright/test'
import { DemoWorld } from './demo-world'
import { choose, confirm, say } from './helpers'
import { installDemoApi } from './install'

test('spoken confirmation never executes, and a missing microphone still allows typing', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechRecognition', { configurable: true, get: () => undefined })
    Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, get: () => undefined })
  })
  const world = new DemoWorld()
  world.seedReadyForCash()
  await installDemoApi(page, world)
  await page.goto('/')
  await choose(page, 'Suresh')
  await page.goto('/jobs/job_1')
  await expect(page.getByRole('heading', { name: 'Kitchen pipe repair' })).toBeVisible()
  await page.getByRole('button', { name: 'Start listening' }).click()
  await expect(page.locator('p').filter({ hasText: 'Speech recognition is not available in this browser' })).toBeVisible()

  await say(page, '500 rupaye cash mile.')
  await expect(page.getByRole('button', { name: /Record ₹500 cash/ })).toBeVisible()
  const confirms = world.confirmRequests
  await say(page, 'Yes, confirm')
  await expect(page.locator('p', { hasText: 'Use the confirmation button. Speech alone will not do it.' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Record ₹500 cash/ })).toBeVisible()
  expect(world.confirmRequests).toBe(confirms)
  expect(world.cashExecutions).toBe(0)

  await confirm(page)
  await expect(page.getByText('Outstanding ₹100')).toBeVisible()
  expect(world.cashExecutions).toBe(1)
})

test('switching demo identity clears the transcript and proposal', async ({ page }) => {
  const world = new DemoWorld()
  world.seedReadyForCash()
  await installDemoApi(page, world)
  await page.goto('/')
  await choose(page, 'Suresh')
  await page.goto('/jobs/job_1')
  await expect(page.getByRole('heading', { name: 'Kitchen pipe repair' })).toBeVisible()
  await say(page, '500 rupaye cash mile.')
  await expect(page.getByRole('button', { name: /Record ₹500 cash/ })).toBeVisible()
  await choose(page, 'Meera')
  await expect(page.getByRole('textbox', { name: 'Type or dictate' })).toHaveValue('')
  await expect(page.getByRole('button', { name: /^Confirm:/ })).toHaveCount(0)
  await choose(page, 'Suresh')
  await expect(page.getByRole('button', { name: /^Confirm:/ })).toHaveCount(0)
})

test('layout stays usable from a narrow phone width', async ({ page }) => {
  const world = new DemoWorld()
  await installDemoApi(page, world)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  await choose(page, 'Suresh')
  await expect(page.getByTestId('clock-banner')).toBeInViewport()
  const mic = await page.getByRole('button', { name: 'Start listening' }).boundingBox()
  expect(mic?.width ?? 0).toBeGreaterThanOrEqual(48)
  expect(mic?.height ?? 0).toBeGreaterThanOrEqual(48)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)

  await page.setViewportSize({ width: 390, height: 844 })
  const phoneOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(phoneOverflow).toBeLessThanOrEqual(1)

  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport)
    await expect(page.getByText('Namaste, Suresh')).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Type or dictate' })).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)
  }

  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.getByText('Namaste, Suresh')).toBeVisible()
  const wideOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(wideOverflow).toBeLessThanOrEqual(1)
})
