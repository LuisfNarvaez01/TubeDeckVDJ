export type Genre =
  | 'reggaeton'
  | 'pop-latino'
  | 'salsa'
  | 'merengue'
  | 'bachata'
  | 'vallenato'
  | 'popular'
  | 'balada'
  | 'rock-es'
  | 'pop-anglo'
  | 'electronica'
  | 'regional-mx'
  | 'champeta'
  | 'rap-hiphop'
  | 'cumbia'
  | 'otros';

/** Artists by genre (lowercase, no accents). Matched against channel, artists and title. */
const LEXICON: Record<Exclude<Genre, 'otros'>, string> = {
  reggaeton:
    'karol g,j balvin,maluma,ozuna,bad bunny,daddy yankee,anuel aa,feid,ryan castro,blessd,myke towers,farruko,nicky jam,don omar,wisin,yandel,rauw alejandro,sech,jhay cortez,arcangel,de la ghetto,zion,lennox,tito el bambino,plan b,alexis y fido,tego calderon,eladio carrion,quevedo,bizarrap,mora,young miko,kevvo,justin quiles,chencho corleone,De La Ghetto,Dalex,Lunay,Brray,Jowell,Randy,Natti Natasha,Becky G,Nio Garcia,Casper Magico,Darell,Cosculluela,Wolfine,Yovngchimi,Ovy On The Drums,Mambo Kingz,Sebastian Yatra,Manuel Turizo,Rvssian,Jory Boy,Beele,Taiu,Totoy El Frio,Mario Bautista,Luar La L,Tainy,El Alfa,Chimbala,Bryant Myers,Arcangel',
  'pop-latino':
    'shakira,juanes,carlos vives,camilo,sebastian yatra,maluma,luis fonsi,enrique iglesias,ricky martin,thalia,paulina rubio,becky g,tini,morat,piso 21,reik,cnco,sofia reyes,greeicy,danna paola,anitta,pedro capo,nacho,carlos baute,ha ash,kali uchis,aitana,lola indigo,rosalia,nathy peluso,mau y ricky,jesse y joy,alejandro sanz,david bisbal,chayanne,marc anthony pop,silvestre dangond pop,andres cepeda,manuel medrano,fonseca,cali y el dandee,Cali y El Dandee,Sebastian Villalobos,Mike Bahia,Lalo Ebratt,Pipe Bueno,Beéle,Tiago Pzk,Mon Laferte,Ana Mena,Karol Sevilla,Natalia Lafourcade,Alvaro Soler,Jesse & Joy,Shakira Bzrp',
  salsa:
    'marc anthony,celia cruz,hector lavoe,willie colon,ruben blades,grupo niche,joe arroyo,gilberto santa rosa,oscar d leon,tito puente,eddie palmieri,la india,victor manuelle,frankie ruiz,dark latin groove,san luis,fruko y sus tesos,guayacan orquesta,orquesta guayacan,la sonora ponceña,la sonora ponce,jimmy bosch,tito nieves,lalo rodriguez,ismael rivera,cheo feliciano,johnny pacheco,bobby valentin,rafael de jesus,andy montanez,maelo ruiz,jerry rivera,luis enrique,roberto roena,los hermanos lebron,la 33,Tony Vega,Eddie Santiago,Adalberto Santiago,El Gran Combo,Son de Cali,Sonora Carruseles,Los Van Van,NG La Banda,Spanish Harlem Orchestra,Michel Cuevas,Sammy Garcia,Barry Rogers',
  merengue:
    'juan luis guerra,elvis crespo,olga tañon,olga tanon,los hermanos rosario,wilfrido vargas,milly quezada,sergio vargas,johnny ventura,fernando villalona,toño rosario,tono rosario,grupo mania,oro solido,eddy herrera,joe veras,los toros band,kinito mendez,Ala Jaza,Jandy Feliz,Pochy y su Cocoband,Zacarias Ferreira,Chichi Peralta,Bonny Cepeda,Rubby Perez,Hector Acosta',
  bachata:
    'romeo santos,aventura,prince royce,anthony santos,monchy y alexandra,zacarias ferreira,frank reyes,raulin rodriguez,xtreme,toby love,leslie grace,joe veras,luis vargas,el chaval de la bachata,teodoro reyes,yoskar sarante,dilsinho,Grupo Extra,Elvis Martinez,Vicente Garcia,Marcos Yaroide,Hector Acosta El Torito,Kiko Rodriguez,Jose Manuel Calderon,Dei V,Mozart La Para',
  vallenato:
    'carlos vives,silvestre dangond,diomedes diaz,jorge celedon,binomio de oro,los diablitos,peter manjarres,kaleth morales,jean carlos centeno,rolando ochoa,los gigantes del vallenato,poncho zuleta,los zuletas,ivan villazon,jorge oñate,jorge onate,los inquietos,martin elias,churo diaz,rafael orozco,bobby cruz,mono zabaleta,Los Betos,Alex Manga,Fernando Meneses,Beto Zabaleta,Los Hermanos Zuleta,Elder Dayan Diaz,Ana del Castillo,Felipe Peláez,Felipe Pelaez,Hernando Marin,Wilfran Castillo,Dayan Diaz,Sergio Luis Rodriguez,Silvestre Dangond y Juancho de la Espriella,Los K-Gos,Poncho y Emilianito',
  popular:
    'el flaco,yeison jimenez,luis alfonso partida,jessi uribe,paola jara,pipe bueno,francy,giovanny ayala,alzate,maluma popular,jhon alex castaño,arelys henao,pipe calderon,yeison jiménez,jhonny rivera,jhonny rivera,alberto plaza,dario gomez,helenita vargas,luis alberto posada,el charrito negro,john alex castano,rigo luna,andres cabas,fabian corrales,marbelle,Los Rancheros de Colombia,Sixto Gallego,Alex Campos,Los Tigrillos,Ricardo Arjona popular,Luis Carlos Guerra,Pipe Pelaez,Lisandro Meza,Jhon Alex Castano,Giovanni Hoyos,Jim Reeves,Los Cantores de Chapala,Deivi Mora',
  balada:
    'ricardo arjona,jesse y joy,camila,reik,cristian castro,jose jose,luis miguel,franco de vita,ricardo montaner,sin bandera,alejandro fernandez,laura pausini,juan gabriel,manuel mijares,emmanuel,mocedades,julio iglesias,roberto carlos,jose luis perales,pablo alboran,melendi,dvicio,morat balada,carlos rivera,gloria trevi,yuri,lucero,rocio durcal,marco antonio solis,mana balada,Diego Torres,Fher Olvera,Gian Marco,Gianluca Vacchi,Axel,Bacilos,Jorge Drexler,Armando Manzanero,Eros Ramazzotti,Cristian Castro,Alexis Chaves',
  'rock-es':
    'soda stereo,mana,heroes del silencio,enanitos verdes,aterciopelados,juanes rock,los prisioneros,cafe tacvba,molotov,los fabulosos cadillacs,el tri,caifanes,gustavo cerati,fito paez,andres calamaro,los bunkers,zoe,jarabe de palo,la ley,los autenticos decadentes,vilma palma,babasonicos,divididos,los piojos,bersuit,chancho en piedra,los tres,Gazpacho,Hombres G,La Oreja de Van Gogh,El Canto del Loco,Los Rodriguez,Los Amigos Invisibles,Maná,Ill Niño,Rata Blanca,Fobia,Panteon Rococo,Los Pericos,Shakira rock,Alex Ubago,Estopa,Fito y Fitipaldis,Extremoduro,Los Enemigos,Ricardo Arjona rock',
  'pop-anglo':
    'ed sheeran,the weeknd,dua lipa,bruno mars,taylor swift,justin bieber,ariana grande,billie eilish,harry styles,adele,coldplay,imagine dragons,maroon 5,rihanna,beyonce,lady gaga,katy perry,shawn mendes,sia,olivia rodrigo,miley cyrus,sabrina carpenter,doja cat,post malone,drake,eminem,the black eyed peas,pitbull,flo rida,usher,jason derulo,charlie puth,lewis capaldi,sam smith,selena gomez,britney spears,michael jackson,madonna,queen,abba,whitney houston,elton john,the beatles,nirvana,linkin park,green day,oasis,bon jovi,guns n roses,u2,metallica,the killers,arctic monkeys,Lil Nas X,Cardi B,Nicki Minaj,Kendrick Lamar,Travis Scott,Roddy Ricch,Camila Cabello,Zayn,One Direction,Jonas Brothers,Meghan Trainor,Ava Max,Tate McRae,Lizzo,Sza,Lorde,Halsey,Khalid,Kanye West,Snoop Dogg,50 Cent,Ice Cube,Dr Dre,Rod Stewart,Phil Collins,Journey,Aerosmith,AC DC,Rolling Stones,Fleetwood Mac,Pink Floyd,Led Zeppelin,Bee Gees,Backstreet Boys,NSync',
  electronica:
    'david guetta,calvin harris,avicii,martin garrix,marshmello,tiesto,alan walker,kygo,zedd,the chainsmokers,swedish house mafia,deadmau5,skrillex,diplo,major lazer,dj snake,afrojack,hardwell,armin van buuren,steve aoki,alesso,cedric gervais,fisher,tchami,peggy gou,fred again,jax jones,robin schulz,lost frequencies,kungs,sofi tukker,black coffee,tomorrowland,Don Diablo,Oliver Heldens,Purple Disco Machine,Meduza,Cola Boy,Disclosure,Rufus Du Sol,Clean Bandit,Gryffin,Illenium,Seven Lions,Odesza,Bob Sinclar,Daft Punk,Justice,Eric Prydz,Carl Cox,Armin,Nicky Romero,R3hab',
  'regional-mx':
    'peso pluma,junior h,grupo frontera,fuerza regida,natanael cano,eslabon armado,gerardo ortiz,banda ms,calibre 50,los tigres del norte,intocable,el fantasma,luis r conriquez,xavi,carin leon,christian nodal,ana barbara,vicente fernandez,pedro fernandez,pepe aguilar,grupo firme,los plebes del rancho,ariel camacho,marca registrada,la adictiva,julion alvarez,espinoza paz,el komander,alejandro fernandez ranchera,jenni rivera,chalino sanchez,lupillo rivera,Los Dos Carnales,T3R Elemento,Tito Double P,Gabito Ballesteros,Yahritza y su Esencia,Oscar Maydon,Netón Vega,Neton Vega,Los Bukis,Los Temerarios,Banda El Recodo,Joan Sebastian,Pesado,Alacranes Musical,Ramon Ayala,Conjunto Primavera',
  champeta:
    'systema solar,mr black,kevin flores,louis towers,fredy leon,sayayín,sayayin,elio boom,rafa perez,el afinaito,charles king,anne swing,melymel,lil silvio y el vega,mr black el presidente,daniela spalla,mala fe,bulova,afrobeats,burna boy,wizkid,rema,tems,ayra starr,davido,asake,tyla,Shatta Wale,Fireboy DML,Fela Kuti,Bomba Estereo,Tribilin Sound,Pacho Rey,Jay Wheeler Afro,Cabas,Tony Dize,Mr Black The Afro Gangsta,Lil Silvio,El Vega,Tribu Baharú,Ulises Bueno,Alcover',
  'rap-hiphop':
    'nanpa basico,alcolirykoz,canserbero,residente,afaz natural,crudo means raw,santa fe klan,gera mx,aleman,trueno,wos,duki,rels b,nach,porta,kase o,ak47,zpu,chojin,tres coronas,la etnnia,cypress hill,control machete',
  cumbia:
    'los angeles azules,sonora dinamita,pastor lopez,los corraleros de majagual,rodolfo aicardi,celso pina,lisandro meza cumbia,grupo kual,aaron y su grupo ilusion,sonora tropicana'
};

const key = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const ARTIST_GENRE = new Map<string, Genre>();
for (const [genre, list] of Object.entries(LEXICON) as Array<[Genre, string]>) {
  for (const name of list.split(',')) {
    const k = key(name);
    // First genre listed wins for artists that cross over (kept at the genre they started in).
    if (k.length >= 3 && !ARTIST_GENRE.has(k)) ARTIST_GENRE.set(k, genre);
  }
}

/** Genre of a known artist name, or null. */
export function lexiconGenre(artist: string): Genre | null {
  return ARTIST_GENRE.get(key(artist)) ?? null;
}

/** All lexicon artist keys (longest first), to search inside titles and channels. */
export const LEXICON_KEYS: ReadonlyArray<[string, Genre]> = Array.from(ARTIST_GENRE.entries()).sort(
  (a, b) => b[0].length - a[0].length
);
