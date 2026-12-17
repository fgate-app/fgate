// Older section tests still create their owner through the UI. Complete the
// new account step, then explicitly skip setup; production networking is not
// part of those tests. The wizard itself has separate end-to-end coverage.
export async function createInitialAccount(page){
 const wizard=page.getByTestId('setup-wizard');
 if(await wizard.isVisible()){
  const password=wizard.locator('input[autocomplete="new-password"]').first();
  await wizard.locator('input[autocomplete="new-password"]').nth(1).fill(await password.inputValue());
  const locale=await page.locator('html').getAttribute('lang');
  await page.getByRole('dialog').getByRole('button',{name:locale==='ru'?'Создать пользователя':locale==='zh-CN'?'创建用户':'Create user',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:locale==='ru'?'Пропустить':locale==='zh-CN'?'跳过':'Skip',exact:true}).click();
  await wizard.waitFor({state:'hidden'});
 }else await page.getByRole('button',{name:/^(Create administrator|Создать администратора)$/}).click();
}
