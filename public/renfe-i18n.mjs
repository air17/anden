import {translate} from './i18n.mjs?v=41';
import {zhRenfeMessages} from './zh-i18n.mjs?v=43';

// Network-specific copy; all shared controls keep the existing locale rules.
export const renfeMessages={
 zh:zhRenfeMessages,
 es:{
  moreDirections:'Ver {count} destinos más',fewerDirections:'Ver menos destinos',hiddenNearest:'Próxima salida oculta: en {minutes} min',unknownPlatform:'Vía sin confirmar',
  subtitle:'Próximos trenes de Cercanías Madrid.',stationTitle:'ESTACIÓN DE CERCANÍAS',dialogTitle:'Estación de Cercanías',
  credit:'Datos de Renfe',disclaimer:'Las horas son aproximadas. Los datos sin previsión en tiempo real se indican como horarios.',
  searchPlaceholder:'Por ejemplo, Atocha o Doce de Octubre',platform:'Vía {platform}',
  noArrivals:'No hay próximas salidas disponibles para esta estación.',
  noFilteredArrivals:'No hay trenes que mostrar con los filtros seleccionados.',
  noSelectedLines:'Selecciona al menos una línea.',
  sourceFailed:'Los datos de Cercanías no están disponibles en este momento.',
  sourceFailedSaved:'Los datos de Cercanías no están disponibles. Se muestra la última información guardada, que puede estar desactualizada.',
  nextStop:'Próxima parada: {stop}',renfeScheduled:'Según horario',renfeNextAt:'Siguiente tren: {time}',renfeDepartureAt:'Salida: {time}',
  renfeStale:'Renfe no ha actualizado el tablón recientemente. Las horas pueden haber cambiado.',
 },
 en:{
  moreDirections:'Show {count} more directions',fewerDirections:'Show fewer directions',hiddenNearest:'Nearest hidden departure: {minutes} min',unknownPlatform:'Track not announced',
  subtitle:'Upcoming trains on Cercanías Madrid.',stationTitle:'CERCANÍAS STATION',dialogTitle:'Cercanías station',
  credit:'Data from Renfe',disclaimer:'Times may change. Timetable-only departures are marked.',
  searchPlaceholder:'For example, Atocha or Doce de Octubre',platform:'Track {platform}',
  noArrivals:'No upcoming departures are available for this station.',
  noFilteredArrivals:'No trains to show with the selected filters.',
  noSelectedLines:'Select at least one line.',
  sourceFailed:'Cercanías departure information is temporarily unavailable.',
  sourceFailedSaved:'Cercanías departure information is unavailable. Showing the last saved board, which may be out of date.',
  nextStop:'Next stop: {stop}',renfeScheduled:'Timetable only',renfeNextAt:'Next train: {time}',renfeDepartureAt:'Departure: {time}',
  renfeStale:'Renfe hasn’t updated this board recently. Departure times may have changed.',
 },
 fr:{
  moreDirections:'Voir {count} directions de plus',fewerDirections:'Voir moins de directions',hiddenNearest:'Prochain départ masqué : dans {minutes} min',unknownPlatform:'Voie non annoncée',
  subtitle:'Les prochains trains de Cercanías Madrid.',stationTitle:'GARE DE CERCANÍAS',dialogTitle:'Gare de Cercanías',
  credit:'Données de Renfe',disclaimer:'Les heures peuvent changer. Les départs sans prévision en temps réel sont signalés.',
  searchPlaceholder:'Par exemple, Atocha ou Doce de Octubre',platform:'Voie {platform}',
  noArrivals:'Aucun prochain départ disponible pour cette gare.',
  noFilteredArrivals:'Aucun train à afficher avec les filtres sélectionnés.',
  noSelectedLines:'Sélectionnez au moins une ligne.',
  sourceFailed:'Les départs de Cercanías sont temporairement indisponibles.',
  sourceFailedSaved:'Les départs de Cercanías sont indisponibles. Le dernier tableau enregistré s’affiche, mais il n’est peut-être plus à jour.',
  nextStop:'Prochain arrêt : {stop}',renfeScheduled:'Horaire prévu',renfeNextAt:'Prochain train : {time}',renfeDepartureAt:'Départ : {time}',
  renfeStale:'Renfe n’a pas actualisé ce tableau récemment. Les heures de départ peuvent avoir changé.',
 },
 uk:{
  moreDirections:'Ще {count} напрямків',fewerDirections:'Згорнути напрямки',hiddenNearest:'Найближчий із прихованих — через {minutes} хв',unknownPlatform:'Колію не вказано',
  subtitle:'Найближчі поїзди Cercanías у Мадриді.',stationTitle:'СТАНЦІЯ CERCANÍAS',dialogTitle:'Станція Cercanías',
  credit:'Дані Renfe',disclaimer:'Час відправлення може змінитися. Поїзди без онлайн-прогнозу позначено «За розкладом».',
  searchPlaceholder:'Наприклад, Atocha або Doce de Octubre',platform:'Колія {platform}',
  noArrivals:'Наразі немає даних про найближчі відправлення з цієї станції.',
  noFilteredArrivals:'Немає поїздів для відображення з вибраними фільтрами.',
  noSelectedLines:'Обери хоча б одну лінію.',
  sourceFailed:'Дані про відправлення Cercanías тимчасово недоступні.',
  sourceFailedSaved:'Дані про відправлення Cercanías недоступні. Показуємо збережене табло. Воно могло застаріти.',
  nextStop:'Наступна зупинка: {stop}',renfeScheduled:'За розкладом',renfeNextAt:'Наступний поїзд: {time}',renfeDepartureAt:'Відправлення: {time}',
  renfeStale:'Renfe давно не оновлювала це табло. Час відправлення міг змінитися.',
 },
 ru:{
  moreDirections:'Ещё {count} направлений',fewerDirections:'Свернуть направления',hiddenNearest:'Ближайшее из скрытых — через {minutes} мин',unknownPlatform:'Путь не указан',
  subtitle:'Ближайшие поезда Cercanías в Мадриде.',stationTitle:'СТАНЦИЯ CERCANÍAS',dialogTitle:'Станция Cercanías',
  credit:'Данные Renfe',disclaimer:'Время отправления может измениться. Поезда без онлайн-прогноза помечены «По расписанию».',
  searchPlaceholder:'Например, Atocha или Doce de Octubre',platform:'Путь {platform}',
  noArrivals:'Сейчас нет данных о ближайших отправлениях с этой станции.',
  noFilteredArrivals:'Нет поездов для отображения с выбранными фильтрами.',
  noSelectedLines:'Выбери хотя бы одну линию.',
  sourceFailed:'Данные об отправлениях Cercanías временно недоступны.',
  sourceFailedSaved:'Данные об отправлениях Cercanías недоступны. Показываем сохранённое табло. Оно могло устареть.',
  nextStop:'Следующая остановка: {stop}',renfeScheduled:'По расписанию',renfeNextAt:'Следующий поезд: {time}',renfeDepartureAt:'Отправление: {time}',
  renfeStale:'Renfe давно не обновляла это табло. Время отправления могло измениться.',
 },
};

const directionPlurals={
 ru:{one:'Ещё {count} направление',few:'Ещё {count} направления',many:'Ещё {count} направлений',other:'Ещё {count} направлений'},
 uk:{one:'Ще {count} напрямок',few:'Ще {count} напрямки',many:'Ще {count} напрямків',other:'Ще {count} напрямків'},
};
export function translateNetwork(lang,key,values={},network='metro'){
 const plural=network==='renfe'&&key==='moreDirections'&&directionPlurals[lang]
  ?directionPlurals[lang][new Intl.PluralRules(lang).select(values.count)]:undefined;
 const template=plural??(network==='renfe'?(renfeMessages[lang]??renfeMessages.en)[key]:undefined);
 return template===undefined?translate(lang,key,values):template.replace(/\{(\w+)\}/g,(_,name)=>String(values[name]??`{${name}}`));
}
