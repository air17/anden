const text={
 es:['Mapa de estaciones','Todas las líneas','Centrar en la estación seleccionada','Mi ubicación','No se puede cargar el mapa.','No se ha podido obtener tu ubicación.','Reintentar','Trazados adaptados','No se ha podido cargar el mapa base.'],
 en:['Station map','All lines','Center on selected station','My location','The map could not be loaded.','Could not find your location.','Retry','Adapted routes','The base map could not be loaded.'],
 fr:['Carte des stations','Toutes les lignes','Centrer sur la station sélectionnée','Ma position','Impossible de charger la carte.','Impossible de vous localiser.','Réessayer','Tracés adaptés','Impossible de charger le fond de carte.'],
 ru:['Карта станций','Все линии','К выбранной станции','Моё местоположение','Не удалось загрузить карту.','Не удалось определить местоположение.','Повторить','Адаптированные трассы','Не удалось загрузить основу карты.'],
 uk:['Карта станцій','Усі лінії','До вибраної станції','Моє розташування','Не вдалося завантажити карту.','Не вдалося визначити розташування.','Спробувати ще','Адаптовані траси','Не вдалося завантажити основу карти.'],
 zh:['车站地图','所有线路','定位到所选车站','我的位置','无法加载地图。','无法获取你的位置。','重试','线路数据已处理','无法加载底图。'],
};
const keys=['title','all','station','me','error','noGeo','retry','adapted','tileError'];
export const railMapCopy=lang=>Object.fromEntries(keys.map((k,i)=>[k,(text[lang]??text.en)[i]]));
