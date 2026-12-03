// No test controls, models or 3D runtime are loaded on ordinary catalog visits.
if (new URLSearchParams(location.search).get('test') === 'calia-3d') {
  if (document.documentElement.dataset.workspaceReady !== 'true') {
    await new Promise(resolve => document.addEventListener('escapade-ready', resolve, { once:true }));
  }
  const style = document.createElement('link');
  style.rel = 'stylesheet'; style.href = 'calia-test.css'; document.head.append(style);
  import('./calia-test.js').catch(error => {
    console.error('Calia 3D test failed to load', error);
    const message = document.createElement('p');
    message.setAttribute('role', 'alert'); message.textContent = 'The 3D test could not load. Please refresh this page.';
    document.querySelector('main').prepend(message);
  });
}
