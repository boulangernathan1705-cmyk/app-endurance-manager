// Isolated workshop data. No database/API writes, Discord notifications or calendar entries.
import type {CrewGroup} from './types.ts';
// [identifiant, nom, catégorie, présence à chaque départ, voitures, coéquipier souhaité]
type DemoEntry = [string, string, string, (string | null)[], string[], string?];
// [départ, identifiant, nom, catégorie, voiture, pilotes, inscrit dans le jeu]
type DemoCrew = [number, string, string, string, string, string[], boolean];
export function workshopExamples(now = Date.now(), communityId?: string): CrewGroup[] {
  const base = new Date(now);
  base.setUTCHours(9, 0, 0, 0);
  const start = (days: number, hours = 0) => base.getTime() + days * 86400000 + hours * 3600000;
  const toyota = 'Toyota GR010 Hybrid',
    peugeot = 'Peugeot 9X8 Evo',
    porsche = 'Porsche 911 GT3 R LMGT3',
    ferrari = 'Ferrari 296 LMGT3';
  function race(id: string, name: string, duration: number, circuit: string, days: number, entries: DemoEntry[], crewDefs: DemoCrew[]) {
    const event: any = {
      id: 'cw-demo-' + id,
      name,
      format: 'endurance',
      circuit,
      categories: ['Hypercar', 'GT3'],
      durationHours: duration,
      durationMinutes: duration * 60,
      version: 1,
      demo: true
    };
    const departures: any[] = [0, 1, 2].map(n => {
      const departureId = event.id + '-d' + n;
      const availability = entries.flatMap(([person, name, cat, options, cars, wish]) =>
        options[n]
          ? [
              {
                id: departureId + '-' + person + '-' + cat,
                participantId: event.id + '-' + person,
                name,
                category: cat,
                status: options[n],
                cars,
                carAny: !cars.length,
                preferredPilot: wish || '',
                version: 1,
                canEdit: true,
                community: communityId ? {id: communityId} : undefined
              }
            ]
          : []
      );
      const crews = crewDefs
        .filter(c => c[0] === n)
        .map(([_, id, name, cat, car, people, gameEntered]) => ({
          id: event.id + '-' + id,
          name,
          category: cat,
          car,
          canManage: true,
          gameEntered,
          version: 1,
          registrationIds: people
            .map(p => availability.find(r => r.participantId === event.id + '-' + p && r.category === cat)?.id)
            .filter(Boolean)
        }));
      return {id: departureId, startsAt: start(days, n * 4), time: ['10:00', '14:00', '18:00'][n], availability, crews};
    });
    event.departures = departures;
    const starts = departures.map(departure => ({
      event,
      game: 'lmu',
      departure,
      startsAt: departure.startsAt,
      crews: departure.crews,
      alone: [],
      requests: []
    }));
    return {event, game: 'lmu', starts, stats: {pilots: 0, requests: 0, incomplete: 0, ready: 0}};
  }
  return [
    race(
      'spa',
      '6H de Spa-Francorchamps',
      6,
      'spa',
      6,
      [
        ['nathan', 'Nathan', 'Hypercar', ['h1,h2,h3', 'h1,h2,h3,h4', null], [toyota, peugeot], 'Alex'],
        ['alex', 'Alex', 'Hypercar', [null, 'h3,h4,h5,h6', 'whole'], [toyota], 'Nathan'],
        ['hugo', 'Hugo', 'Hypercar', ['whole', null, null], [peugeot]],
        ['maxime', 'Maxime', 'Hypercar', ['whole', 'whole', 'whole'], [toyota, peugeot]],
        ['julien', 'Julien', 'GT3', ['whole', 'h1,h2,h3', null], [porsche]],
        ['thomas', 'Thomas', 'GT3', ['h4,h5,h6', 'whole', null], [porsche, ferrari]],
        ['paul', 'Paul', 'GT3', [null, 'whole', 'whole'], []],
        ['antoine', 'Antoine', 'GT3', ['whole', null, 'whole'], [ferrari]],
        ['lea', 'Léa', 'GT3', [null, 'h1,h2,h3', 'h4,h5,h6'], [porsche]],
        ['lea', 'Léa', 'Hypercar', [null, null, 'whole'], [toyota]]
      ],
      [
        [1, 'hc1', 'Équipage 01', 'Hypercar', toyota, ['nathan'], false],
        [0, 'gt1', 'Équipage 02', 'GT3', porsche, ['julien', 'thomas'], true],
        [2, 'gt2', 'Équipage 03', 'GT3', ferrari, ['antoine'], false]
      ]
    ),
    race(
      'monza',
      '4H de Monza',
      4,
      'monza',
      10,
      [
        ['camille', 'Camille', 'Hypercar', ['h1,h2', 'whole', null], [toyota]],
        ['romain', 'Romain', 'Hypercar', ['h3,h4', null, 'whole'], [toyota]],
        ['sarah', 'Sarah', 'GT3', ['whole', 'h1,h2', null], [ferrari]],
        ['lucas', 'Lucas', 'GT3', [null, 'h3,h4', 'whole'], [ferrari, porsche]],
        ['emma', 'Emma', 'GT3', ['whole', 'whole', 'whole'], []],
        ['kevin', 'Kévin', 'Hypercar', [null, 'whole', 'whole'], [peugeot]]
      ],
      [
        [0, 'hc1', 'Équipage 01', 'Hypercar', toyota, ['camille'], false],
        [1, 'gt1', 'Équipage 02', 'GT3', ferrari, ['sarah'], false]
      ]
    )
  ];
}
