// The three indexable boards share this copy with their language-adaptive entry points.
const metadata={
 es:[
 ['Horarios del Metro de Madrid y próximos trenes | Andén','¿Cuándo llega tu próximo tren? Consulta los horarios y tiempos de espera del Metro de Madrid, sus líneas, estaciones e incidencias.'],
 ['Horarios de Cercanías Madrid y próximos trenes | Andén','Consulta los horarios de Cercanías Renfe Madrid, cuándo sale tu próximo tren, su destino, la vía y las incidencias de tu línea.'],
 ['Horarios de autobuses de Madrid y próximas llegadas | Andén','¿Cuánto falta para el autobús? Consulta las próximas llegadas de EMT y autobuses interurbanos, busca tu parada en el mapa y descubre BiciMAD.']],
 en:[
 ['Madrid Metro timetables and next trains | Andén','Find your next Madrid Metro train, arrival times, stations, lines and service disruptions.'],
 ['Madrid Cercanías train timetables and departures | Andén','Check Renfe Cercanías Madrid timetables, upcoming departures, destinations, announced tracks and service changes.'],
 ['Madrid bus timetables and next arrivals | Andén','Check EMT and interurban bus arrival times, find a stop by name or number, explore the stop map and BiciMAD.']],
 fr:[
 ['Métro de Madrid : horaires et prochains trains | Andén','Consultez les horaires du métro de Madrid, les prochains trains, les stations, les lignes et les perturbations.'],
 ['Cercanías Madrid : horaires et prochains trains | Andén','Consultez les horaires des trains Renfe Cercanías à Madrid, les prochains départs, les destinations, les voies et les perturbations.'],
 ['Bus de Madrid : horaires et prochains passages | Andén','Consultez les prochains bus EMT et interurbains, trouvez votre arrêt sur la carte et consultez les disponibilités BiciMAD.']],
 ru:[
 ['Метро Мадрида: расписание и ближайшие поезда | Andén','Узнай, когда придёт следующий поезд метро Мадрида. Расписание по станциям и линиям, время ожидания и изменения в движении.'],
 ['Cercanías Мадрид: расписание электричек | Andén','Когда отправится следующая электричка? Расписание Renfe Cercanías в Мадриде по станциям и направлениям, номера путей и изменения в движении.'],
 ['Автобусы Мадрида: расписание и время прибытия | Andén','Когда придёт автобус EMT или пригородный автобус? Найди остановку по названию или номеру, посмотри ближайшие рейсы и станции BiciMAD на карте.']],
 uk:[
 ['Метро Мадрида: розклад і найближчі поїзди | Andén','Дізнайся, коли прибуде наступний поїзд метро Мадрида. Розклад за станціями та лініями, час очікування та зміни в русі.'],
 ['Cercanías Мадрид: розклад електричок | Andén','Розклад поїздів Renfe Cercanías у Мадриді, найближчі відправлення, напрямки, колії та зміни руху.'],
 ['Автобуси Мадрида: розклад і час прибуття | Andén','Коли прибуде автобус EMT чи приміський автобус? Знайди зупинку за назвою чи номером, переглянь найближчі рейси та станції BiciMAD на карті.']],
 zh:[
 ['马德里地铁时刻表与下一班列车 | Andén','查询马德里地铁时刻表、下一班列车到站时间、线路、车站和运营变更。'],
 ['马德里 Cercanías 近郊铁路时刻表 | Andén','查询马德里 Renfe Cercanías 列车时刻表、下一班列车、目的地、发车股道和运营变更。'],
 ['马德里公交时刻表与到站时间 | Andén','查询 EMT 市区公交和城际公交到站时间，按站名或编号搜索、查看公交站点地图及 BiciMAD。']]
};

export function boardMetadata(network,lang){
 return (metadata[lang]??metadata.es)[({metro:0,renfe:1,bus:2})[network]];
}
export function localizeMetadata(doc,network,lang){
 const [title,description]=boardMetadata(network,lang);
 doc.title=title;
 for(const key of ['name="description"','property="og:description"','name="twitter:description"'])doc.querySelector('meta['+key+']')?.setAttribute('content',description);
 for(const key of ['property="og:title"','name="twitter:title"'])doc.querySelector('meta['+key+']')?.setAttribute('content',title);
}
