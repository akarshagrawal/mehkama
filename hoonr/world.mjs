// All footprints use inclusive 32px tile coordinates [left, top, right, bottom].
// Paint walkways first, subtract furniture, then intersect actions with clear ground.
// Each destination is also a named spawn so navigation and doorways use the same layout.
export const buildings = {
    games: { door: [5, 9, 6, 9], arrival: [5, 11] },
    office: { door: [17, 9, 19, 9], arrival: [18, 11] },
    cafe: { door: [31, 9, 32, 9], arrival: [31, 11] },
    library: { door: [42, 9, 43, 9], arrival: [42, 11] },
};

export const world = {
    garden: {
        name: "Campus garden",
        description: "The promenade connects all four buildings. Walk up to a door to enter.",
        spawn: [17, 11, 20, 11],
        open: [
            [1, 11, 46, 12], [5, 9, 6, 10], [17, 9, 19, 10], [31, 9, 32, 10], [42, 9, 43, 10],
            [7, 13, 46, 15], [10, 16, 46, 27], [1, 27, 46, 29],
            [1, 19, 12, 20], [1, 21, 3, 24], [1, 25, 9, 26],
        ],
        blocked: [
            // Willow, pond, bridge approach, flower beds and lamps.
            [1, 12, 5, 12], [9, 13, 11, 14], [12, 12, 12, 13], [10, 16, 12, 16],
            [10, 18, 11, 19], [10, 21, 11, 23], [1, 21, 2, 24], [1, 25, 3, 25],
            [4, 25, 6, 26], [7, 25, 9, 26], [10, 25, 11, 25], [12, 26, 12, 27],
            [1, 26, 1, 27], [15, 26, 15, 27], [32, 26, 32, 27], [35, 26, 35, 27], [46, 26, 46, 27],
            // Central lawn with flowering trees and four benches.
            [16, 14, 18, 16], [17, 17, 17, 17], [21, 15, 26, 15], [27, 13, 28, 13],
            [29, 14, 32, 16], [30, 17, 31, 17], [15, 19, 15, 20], [32, 19, 32, 20],
            [16, 22, 19, 24], [17, 25, 18, 25], [16, 26, 18, 26], [21, 25, 26, 26],
            [28, 22, 31, 24], [30, 25, 31, 26],
            // Telephone kiosk, picnic lawn and frangipani.
            [35, 12, 35, 13], [36, 14, 37, 14], [42, 12, 46, 13], [45, 14, 45, 15],
            [39, 15, 41, 18], [37, 17, 38, 18], [42, 17, 42, 18], [44, 18, 46, 18],
            [35, 18, 36, 20], [43, 20, 46, 21], [35, 24, 37, 26], [46, 23, 46, 24],
            [43, 26, 45, 26], [41, 23, 41, 23],
        ],
        places: {
            Lawn: ["Garden lawn", 23, 19], Bridge: ["Koi bridge", 7, 19],
            Phone: ["Telephone booth", 40, 19], Picnic: ["Picnic blanket", 40, 24],
        },
        actions: { Telephone: [[38, 19, 42, 20]] },
    },
    office: {
        name: "Hoonr HQ",
        description: "Twelve workstations, a lounge and a glass boardroom. Exit beside the fountain.",
        spawn: [22, 13, 25, 15],
        open: [
            [1, 14, 46, 29], [15, 7, 16, 13], [31, 7, 32, 13],
            [16, 10, 31, 13], [18, 11, 29, 13],
            [4, 13, 12, 13], [6, 10, 12, 12],
            [36, 9, 45, 12], [37, 13, 43, 13],
            [16, 30, 20, 30], [27, 30, 31, 30],
        ],
        blocked: [
            [15, 7, 15, 7], [15, 10, 15, 13], [32, 7, 32, 7], [19, 10, 28, 10],
            [6, 10, 12, 10], [10, 11, 12, 11], [11, 12, 12, 12],
            [37, 9, 43, 11], [38, 12, 42, 12],
            [1, 16, 13, 18], [34, 16, 46, 18],
            [3, 20, 12, 22], [35, 20, 44, 22], [3, 25, 12, 27], [35, 25, 44, 27],
            [19, 19, 28, 25], [21, 28, 25, 29], [1, 29, 1, 29], [46, 29, 46, 29],
        ],
        exits: [[16, 30, 20, 30], [27, 30, 31, 30]],
        places: {
            Reception: ["Reception", 23, 14], Chat: ["Teams lounge", 8, 12], Meet: ["Boardroom", 40, 13],
            West: ["West desks", 8, 24], East: ["East desks", 39, 24], Tea: ["Coffee bar", 23, 26],
        },
        actions: { Lounge: [[4, 9, 13, 13]], Boardroom: [[36, 9, 45, 13]] },
    },
    games: {
        name: "Clubhouse",
        description: "Play Pocket pairs, race at the console, shoot pool or make music. Press Space near a station.",
        spawn: [21, 15, 26, 16],
        open: [
            [1, 15, 46, 17], [3, 11, 16, 14], [19, 10, 28, 14], [35, 11, 46, 14],
            [19, 18, 28, 27], [2, 23, 18, 27], [29, 23, 45, 27], [20, 28, 27, 30],
        ],
        blocked: [
            [3, 11, 11, 11], [13, 11, 16, 12], [4, 13, 8, 13], [9, 13, 10, 13],
            [20, 10, 27, 10], [35, 11, 36, 11], [37, 12, 39, 12], [40, 12, 42, 12],
            [35, 14, 35, 14], [45, 14, 46, 14], [45, 11, 46, 11],
            [5, 23, 14, 25], [6, 26, 6, 26], [14, 26, 14, 26], [17, 23, 18, 23],
            [29, 23, 29, 23], [31, 23, 36, 24], [37, 23, 37, 25],
            [39, 23, 43, 26], [44, 23, 45, 23],
        ],
        exits: [[20, 30, 27, 30]],
        places: {
            Arcade: ["Arcade", 7, 12], Race: ["Racing console", 40, 14],
            Pool: ["Pool table", 10, 27], Piano: ["Piano", 33, 25], Drums: ["Drum kit", 41, 27],
        },
        actions: {
            ArcadeCabinets: [[3, 11, 16, 14], [4, 15, 15, 15]],
            Console: [[35, 11, 46, 15]],
            Billiards: [[3, 23, 16, 27]],
            PianoKeys: [[29, 23, 36, 27]],
            DrumKit: [[37, 23, 45, 27]],
        },
    },
    cafe: {
        name: "Cafeteria",
        description: "Meet at the counter for coffee or start a conversation by the water cooler.",
        spawn: [21, 16, 26, 17],
        open: [[1, 13, 46, 28], [18, 10, 28, 12], [29, 11, 46, 12], [20, 29, 27, 30]],
        blocked: [
            [39, 14, 46, 19], [38, 17, 38, 18], [45, 20, 46, 21], [43, 20, 43, 20],
            [1, 17, 1, 19], [3, 18, 8, 21], [12, 18, 17, 21], [8, 23, 12, 26],
            [30, 20, 40, 25], [18, 27, 19, 28], [28, 27, 29, 28],
        ],
        exits: [[20, 30, 27, 30]],
        places: {
            Lunch: ["Food counter", 10, 14], Water: ["Water cooler", 30, 12],
            Bistro: ["Café tables", 10, 20], Dining: ["Communal table", 35, 26],
        },
        actions: { Cooler: [[28, 11, 32, 13]] },
    },
    library: {
        name: "Library & wellness",
        description: "Read, stretch, paint or meet for chess. The front door leads back to the garden.",
        spawn: [20, 15, 27, 16],
        open: [[1, 14, 46, 17], [3, 9, 22, 13], [25, 8, 45, 13], [20, 18, 27, 29],
            [1, 26, 45, 28], [20, 29, 26, 30]],
        blocked: [[7, 10, 7, 10], [8, 9, 18, 10], [9, 11, 11, 11], [16, 11, 18, 12],
            [25, 8, 26, 8], [41, 9, 43, 10], [42, 11, 43, 11], [44, 8, 45, 10],
            [3, 13, 3, 13], [44, 13, 45, 13], [1, 26, 2, 26], [5, 26, 15, 26],
            [7, 27, 8, 27], [14, 27, 15, 27], [32, 26, 40, 26], [45, 26, 45, 26]],
        exits: [[20, 30, 26, 30]],
        places: { Books: ["Reading room", 13, 12], Yoga: ["Yoga studio", 34, 10],
            Paint: ["Art studio", 11, 27], Chess: ["Chess corner", 36, 27] },
        actions: {},
    },
};
