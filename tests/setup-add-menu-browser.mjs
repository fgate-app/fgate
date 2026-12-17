import {chromium,webkit,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {storybookServer} from './fixtures/storybook-server.mjs';
const {base,close}=await storybookServer();
try{for(const type of [chromium,webkit]){
 const browser=await type.launch({...type===chromium?{channel:'chrome'}:{},headless:true});
 try{const page=await browser.newPage();
  for(const locale of ['en','ru','zh-CN']){
   const dictionary=JSON.parse(readFileSync(`web/src/locales/${locale}.json`)),t=key=>dictionary[key] || key;
   await page.goto(`${base}/iframe.html?id=settings-initial-setup-wizard--existing-user&args=probeMs:20&globals=locale:${locale}`);
   await expect(page.getByTestId('setup-connections')).toHaveAttribute('aria-busy','false');
   const actions=page.locator('.setup-connections .data-card-actions'),trigger=actions.getByRole('button',{name:t('setup.addVpn'),exact:true});
   await expect(trigger).toHaveCount(1);
   await expect(actions.getByRole('button',{name:t('Добавить конфиг'),exact:true})).toHaveCount(0);
   await expect(actions.getByRole('button',{name:t('Добавить подписку'),exact:true})).toHaveCount(0);
   await trigger.click();
   const menu=page.getByRole('menu',{name:t('setup.addVpn'),exact:true});await expect(menu.getByRole('menuitem')).toHaveCount(2);
   await expect(menu).toBeVisible();await expect(menu.getByRole('menuitem').first()).toHaveText(t('Добавить конфиг'));
   await page.keyboard.press('Enter');
   const gateway=page.getByRole('dialog',{name:t('Новая точка выхода'),exact:true});await expect(gateway).toBeVisible();
   await expect(menu).not.toBeVisible();await page.keyboard.press('Escape');await expect(gateway).not.toBeVisible();await expect(page.locator('dialog[open]')).toHaveCount(1);
   await trigger.click();await page.getByRole('menuitem',{name:t('Добавить подписку'),exact:true}).click();
   const subscription=page.getByRole('dialog',{name:t('Добавить подписку'),exact:true});await expect(subscription.getByTestId('subscription-url')).toBeVisible();
   await page.keyboard.press('Escape');await expect(subscription).not.toBeVisible();await expect(page.locator('dialog[open]')).toHaveCount(1);await expect(trigger).toBeVisible();
  }
  console.log(type.name()+': Add VPN menu, keyboard gateway action and subscription form passed in EN/RU/zh-CN.');
 }finally{await browser.close();}
}}finally{await close();}
