import {translate} from './i18n.mjs';
import {zhRenfeMessages} from './zh-i18n.mjs';

// Network-specific copy; all shared controls keep the existing locale rules.
export const renfeMessages={
 zh:zhRenfeMessages,
 es:{
  subtitle:'Próximos trenes de Cercanías Madrid.',stationTitle:'ESTACIÓN DE CERCANÍAS',dialogTitle:'Estación de Cercanías',
  credit:'Datos de Renfe',disclaimer:'Las horas son aproximadas. Los datos sin previsión en tiempo real se indican como horarios.',
  searchPlaceholder:'Por ejemplo, Atocha o Doce de Octubre',platform:'Vía {platform}',
  noArrivals:'No hay próximas salidas disponibles para esta estación.',
  noFilteredArrivals:'No hay trenes que mostrar con los filtros seleccionados.',
  noSelectedLines:'Selecciona al menos una línea.',
  sourceFailed:'Los datos de Cercanías no están disponibles en este momento.',
  sourceFailedSaved:'Los datos de Cercanías no están disponibles. Se muestra la última información guardada, que puede estar desactualizada.',
  renfeScheduled:'Según horario',renfeDepartureAt:'Salida: {time}',
  renfeStale:'Renfe no ha actualizado el tablón recientemente. Las horas pueden haber cambiado.',
 },
 en:{
  subtitle:'Upcoming trains on Cercanías Madrid.',stationTitle:'CERCANÍAS STATION',dialogTitle:'Cercanías station',
  credit:'Data from Renfe',disclaimer:'Times may change. Timetable-only departures are marked.',
  searchPlaceholder:'For example, Atocha or Doce de Octubre',platform:'Track {platform}',
  noArrivals:'No upcoming departures are available for this station.',
  noFilteredArrivals:'No trains to show with the selected filters.',
  noSelectedLines:'Select at least one line.',
  sourceFailed:'Cercanías departure information is temporarily unavailable.',
  sourceFailedSaved:'Cercanías departure information is unavailable. Showing the last saved board, which may be out of date.',
  renfeScheduled:'Timetable only',renfeDepartureAt:'Departure: {time}',
  renfeStale:'Renfe hasn’t updated this board recently. Departure times may have changed.',
 },
 fr:{
  subtitle:'Les prochains trains de Cercanías Madrid.',stationTitle:'GARE DE CERCANÍAS',dialogTitle:'Gare de Cercanías',
  credit:'Données de Renfe',disclaimer:'Les heures peuvent changer. Les départs sans prévision en temps réel sont signalés.',
  searchPlaceholder:'Par exemple, Atocha ou Doce de Octubre',platform:'Voie {platform}',
  noArrivals:'Aucun prochain départ disponible pour cette gare.',
  noFilteredArrivals:'Aucun train à afficher avec les filtres sélectionnés.',
  noSelectedLines:'Sélectionnez au moins une ligne.',
  sourceFailed:'Les départs de Cercanías sont temporairement indisponibles.',
  sourceFailedSaved:'Les départs de Cercanías sont indisponibles. Le dernier tableau enregistré s’affiche, mais il n’est peut-être plus à jour.',
  renfeScheduled:'Horaire prévu',renfeDepartureAt:'Départ : {time}',
  renfeStale:'Renfe n’a pas actualisé ce tableau récemment. Les heures de départ peuvent avoir changé.',
 },
 uk:{
  subtitle:'Найближчі поїзди Cercanías у Мадриді.',stationTitle:'СТАНЦІЯ CERCANÍAS',dialogTitle:'Станція Cercanías',
  credit:'Дані Renfe',disclaimer:'Час відправлення може змінитися. Поїзди без онлайн-прогнозу позначено «За розкладом».',
  searchPlaceholder:'Наприклад, Atocha або Doce de Octubre',platform:'Колія {platform}',
  noArrivals:'Наразі немає даних про найближчі відправлення з цієї станції.',
  noFilteredArrivals:'Немає поїздів для відображення з вибраними фільтрами.',
  noSelectedLines:'Обери хоча б одну лінію.',
  sourceFailed:'Дані про відправлення Cercanías тимчасово недоступні.',
  sourceFailedSaved:'Дані про відправлення Cercanías недоступні. Показуємо збережене табло. Воно могло застаріти.',
  renfeScheduled:'За розкладом',renfeDepartureAt:'Відправлення: {time}',
  renfeStale:'Renfe давно не оновлювала це табло. Час відправлення міг змінитися.',
 },
 ru:{
  subtitle:'Ближайшие поезда Cercanías в Мадриде.',stationTitle:'СТАНЦИЯ CERCANÍAS',dialogTitle:'Станция Cercanías',
  credit:'Данные Renfe',disclaimer:'Время отправления может измениться. Поезда без онлайн-прогноза помечены «По расписанию».',
  searchPlaceholder:'Например, Atocha или Doce de Octubre',platform:'Путь {platform}',
  noArrivals:'Сейчас нет данных о ближайших отправлениях с этой станции.',
  noFilteredArrivals:'Нет поездов для отображения с выбранными фильтрами.',
  noSelectedLines:'Выбери хотя бы одну линию.',
  sourceFailed:'Данные об отправлениях Cercanías временно недоступны.',
  sourceFailedSaved:'Данные об отправлениях Cercanías недоступны. Показываем сохранённое табло. Оно могло устареть.',
  renfeScheduled:'По расписанию',renfeDepartureAt:'Отправление: {time}',
  renfeStale:'Renfe давно не обновляла это табло. Время отправления могло измениться.',
 },
};

export function translateNetwork(lang,key,values={},network='metro'){
 const template=network==='renfe'?(renfeMessages[lang]??renfeMessages.en)[key]:undefined;
 return template===undefined?translate(lang,key,values):template.replace(/\{(\w+)\}/g,(_,name)=>String(values[name]??`{${name}}`));
}
