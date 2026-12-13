export async function confirmPressReview(page, {onReview,returnToEditor=false}={}) {
  const state=await page.waitForFunction(()=>{
    const dialog=document.querySelector("dialog.press-review[open]");
    if(dialog) return "review";
    const panel=document.querySelector("[data-export-state]");
    const meter=panel?.querySelector("progress");
    if(panel && (panel.dataset.exportState!=="running" || meter?.value>=10)) return "finished";
    return false;
  },null,{timeout:90000});
  if(await state.jsonValue()!=="review") return null;
  const panel=page.locator("dialog.press-review[open]");
  const text=await panel.innerText();
  await onReview?.(text,panel);
  await panel.getByRole("button",{name:returnToEditor?"返回调整":"已核对，继续导出",exact:true}).click();
  return text;
}
