chrome.runtime.sendMessage({ type: 'getPopupState' }).then((s) => {
  document.getElementById('scanned').textContent = s?.today?.scanned ?? 0;
  document.getElementById('filtered').textContent = s?.today?.filtered ?? 0;
});
document.getElementById('openDashboard').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});
