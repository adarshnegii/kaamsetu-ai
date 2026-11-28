import { expect, test } from '@playwright/test'
import { DemoWorld } from './demo-world'
import { choose, confirm, say } from './helpers'
import { installDemoApi } from './install'

test('an offline cash confirmation replays once and stays out of the balance until then', async ({ page }) => {
  const world = new DemoWorld()
  world.seedReadyForCash()
  await installDemoApi(page, world)
  await page.goto('/')
  await choose(page, 'Suresh')
  await page.goto('/jobs/job_1')
  await expect(page.getByRole('heading', { name: 'Kitchen pipe repair' })).toBeVisible()
  await say(page, '500 rupaye cash mile.')
  await page.context().setOffline(true)
  await confirm(page)
  await expect(page.getByText('Outstanding ₹600')).toBeVisible()
  await expect(page.getByRole('button', { name: /waiting to sync/ })).toBeVisible()
  expect(world.cashExecutions).toBe(0)

  await choose(page, 'Meera')
  await expect(page.getByRole('button', { name: /waiting to sync/ })).toHaveCount(0)

  await choose(page, 'Suresh')
  await page.context().setOffline(false)
  await page.goto('/jobs/job_1')
  await expect(page.getByText('Outstanding ₹100')).toBeVisible()
  expect(world.cashExecutions).toBe(1)
})

test('reversing a receipt needs another explicit confirmation', async ({ page }) => {
  const world = new DemoWorld()
  world.seedReadyForCash()
  await installDemoApi(page, world)
  await page.goto('/')
  await choose(page, 'Suresh')
  await page.goto('/jobs/job_1')
  await expect(page.getByRole('heading', { name: 'Kitchen pipe repair' })).toBeVisible()
  await say(page, '500 rupaye cash mile.')
  await confirm(page)
  await expect(page.getByText('Outstanding ₹100')).toBeVisible()
  await page.getByRole('button', { name: 'Reverse this ₹500 receipt' }).click()
  await confirm(page)
  await expect(page.getByText('Outstanding ₹600')).toBeVisible()
  await expect(page.getByText('Reversal ₹500')).toBeVisible()
})
