(() => {
  const byId = id => document.getElementById(id);
  const pages = ['homeView','dyoznaView','reports','followupView','pendingView'];
  const departments = {
    crusher: {name:'كسارة',icon:'crusher'},
    mixer: {name:'عجانة',icon:'mixing-unit'},
    film: {name:'فيلم',icon:'film'},
    adhesive: {name:'مادة لاصقه',icon:'adhesive'},
    bitumen: {name:'بيتومين',icon:'bitumen'},
  };
  const tools = {
    materials: {name:'مصفوفه خامات',icon:'matrix'},
    cleanliness: {name:'قائمة تحقق نظافة',icon:'clean'},
  };
  let previousPath = '';
  function renderRoute() {
    const path = location.hash === '#reports' ? '/dyozna/monthly' : (location.hash.slice(1) || '/');
    const segments = path.split('/').filter(Boolean);
    const inDyozna = segments[0] === 'dyozna';
    const monthly = inDyozna && segments[1] === 'monthly';
    const followup = inDyozna && (segments[1] === 'daily' || segments[1] === 'followup');
    const pending = inDyozna ? tools[segments[1]] : departments[segments[0]];
    const active = monthly ? 'reports' : followup ? 'followupView' : pending ? 'pendingView' : inDyozna ? 'dyoznaView' : 'homeView';
    for (const page of pages) byId(page).hidden = page !== active;
    const crumbs = [{label:'الرئيسية',href:'#/'}];
    if (inDyozna) crumbs.push({label:'ديوزنا',href:'#/dyozna'});
    if (monthly) crumbs.push({label:'تقرير انتاج شهري',href:'#/dyozna/monthly'});
    if (followup) crumbs.push({label:'تقرير متابعة إنتاج قسم خلط الوصلات',href:'#/dyozna/daily'});
    if (pending) {
      crumbs.push({label:pending.name,href:location.hash});
      byId('pendingTitle').textContent = pending.name;
      byId('pendingIcon').setAttribute('href','#' + pending.icon);
      byId('pendingBack').href = inDyozna ? '#/dyozna' : '#/';
      byId('pendingBack').textContent = inDyozna ? 'العودة إلى ديوزنا' : 'العودة للأقسام';
    }
    byId('breadcrumbs').replaceChildren(...crumbs.map((crumb,index) => {
      const link = document.createElement('a');
      link.href = crumb.href;
      link.textContent = crumb.label;
      if (index === crumbs.length - 1) link.setAttribute('aria-current','page');
      return link;
    }));
    const title = crumbs.at(-1).label;
    document.title = title + ' | KBS';
    window.dispatchEvent(new CustomEvent('kbs:route', {detail: {active, path}}));
    if (path !== previousPath) {
      previousPath = path;
      byId(active).scrollIntoView({block:'start'});
    }
  }
  window.addEventListener('hashchange',renderRoute);
  renderRoute();
})();
