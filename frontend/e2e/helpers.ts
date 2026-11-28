import { expect, type Page } from '@playwright/test'

export async function choose(page: Page, name: string): Promise<void> {
  await page.getByRole('radio', { name: new RegExp(name, 'i') }).check()
}

export async function say(page: Page, text: string): Promise<void> {
  const box = page.getByRole('textbox', { name: 'Type or dictate' })
  await box.fill(text)
  await page.getByRole('button', { name: 'Send transcript' }).click()
}

export async function confirm(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Confirm:/ }).click()
}

export async function expectBanner(page: Page, pattern: RegExp): Promise<void> {
  await expect(page.getByTestId('clock-banner')).toContainText(pattern)
}

export async function openKitchenJob(page: Page): Promise<void> {
  await page.getByRole('link', { name: /Kitchen pipe repair/ }).click()
  await expect(page.getByRole('heading', { name: 'Kitchen pipe repair' })).toBeVisible()
}
