/**
 * Образцы выгрузок для кино — для локальной проверки, не для прода.
 *
 * Пишет в папку из аргумента выгрузки трёх тестовых людей из сида зала:
 * «качок» — CSV IMDb (боевики, фантастика, Нолан, Вильнёв, криминальные
 * сериалы), «соня» — ZIP Letterboxd с фильмами и CSV IMDb с сериалами (аниме,
 * драмы, мелодрамы, Миядзаки), «фастфуд» — CSV IMDb (комедии, супергерои,
 * ужасы, Pixar, ситкомы). Форматы — как у настоящих выгрузок, импорт идёт
 * через тот же путь, что у троих.
 *
 * Тайтлы настоящие, tt-номера тоже — с ключом TMDB они дотянутся до постеров.
 * Рейтинги IMDb и голоса — округлённые на память, для разброса, а не справка.
 * Оценки людей выдуманы: вкус персонажа + качество фильма + шум, с семенем.
 *
 *   node scripts/cinema-sample.mjs /tmp/cinema-sample
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

const out = process.argv[2];
if (!out) {
  console.error('usage: node scripts/cinema-sample.mjs <folder>');
  process.exit(1);
}
mkdirSync(out, { recursive: true });

// tt, название, год, тип, жанры IMDb, режиссёры, минуты, рейтинг IMDb, голоса (тыс.)
const M = 'Movie';
const S = 'TV Series';
const MS = 'TV Mini Series';
const TITLES = [
  ['tt0111161', 'The Shawshank Redemption', 1994, M, 'Drama', 'Frank Darabont', 142, 9.3, 2900],
  ['tt0068646', 'The Godfather', 1972, M, 'Crime, Drama', 'Francis Ford Coppola', 175, 9.2, 2000],
  ['tt0071562', 'The Godfather Part II', 1974, M, 'Crime, Drama', 'Francis Ford Coppola', 202, 9.0, 1400],
  ['tt0468569', 'The Dark Knight', 2008, M, 'Action, Crime, Drama', 'Christopher Nolan', 152, 9.0, 2900],
  ['tt0372784', 'Batman Begins', 2005, M, 'Action, Crime, Drama', 'Christopher Nolan', 140, 8.2, 1600],
  ['tt1345836', 'The Dark Knight Rises', 2012, M, 'Action, Drama', 'Christopher Nolan', 164, 8.4, 1800],
  ['tt1375666', 'Inception', 2010, M, 'Action, Adventure, Sci-Fi', 'Christopher Nolan', 148, 8.8, 2600],
  ['tt0816692', 'Interstellar', 2014, M, 'Adventure, Drama, Sci-Fi', 'Christopher Nolan', 169, 8.7, 2300],
  ['tt0482571', 'The Prestige', 2006, M, 'Drama, Mystery, Sci-Fi', 'Christopher Nolan', 130, 8.5, 1400],
  ['tt0209144', 'Memento', 2000, M, 'Mystery, Thriller', 'Christopher Nolan', 113, 8.4, 1300],
  ['tt15398776', 'Oppenheimer', 2023, M, 'Biography, Drama, History', 'Christopher Nolan', 180, 8.3, 850],
  ['tt6723592', 'Tenet', 2020, M, 'Action, Sci-Fi, Thriller', 'Christopher Nolan', 150, 7.3, 600],
  ['tt5013056', 'Dunkirk', 2017, M, 'Action, Drama, History', 'Christopher Nolan', 106, 7.8, 750],
  ['tt1160419', 'Dune', 2021, M, 'Action, Adventure, Drama', 'Denis Villeneuve', 155, 8.0, 900],
  ['tt15239678', 'Dune: Part Two', 2024, M, 'Action, Adventure, Drama', 'Denis Villeneuve', 166, 8.5, 650],
  ['tt1856101', 'Blade Runner 2049', 2017, M, 'Action, Drama, Mystery', 'Denis Villeneuve', 164, 8.0, 680],
  ['tt2543164', 'Arrival', 2016, M, 'Drama, Mystery, Sci-Fi', 'Denis Villeneuve', 116, 7.9, 800],
  ['tt3397884', 'Sicario', 2015, M, 'Action, Crime, Drama', 'Denis Villeneuve', 121, 7.6, 470],
  ['tt1392214', 'Prisoners', 2013, M, 'Crime, Drama, Mystery', 'Denis Villeneuve', 153, 8.1, 820],
  ['tt0137523', 'Fight Club', 1999, M, 'Drama', 'David Fincher', 139, 8.8, 2400],
  ['tt0114369', 'Se7en', 1995, M, 'Crime, Drama, Mystery', 'David Fincher', 127, 8.6, 1800],
  ['tt2267998', 'Gone Girl', 2014, M, 'Drama, Mystery, Thriller', 'David Fincher', 149, 8.1, 1100],
  ['tt0443706', 'Zodiac', 2007, M, 'Crime, Drama, Mystery', 'David Fincher', 157, 7.7, 620],
  ['tt1285016', 'The Social Network', 2010, M, 'Biography, Drama', 'David Fincher', 120, 7.8, 790],
  ['tt0110912', 'Pulp Fiction', 1994, M, 'Crime, Drama', 'Quentin Tarantino', 154, 8.9, 2200],
  ['tt0105236', 'Reservoir Dogs', 1992, M, 'Crime, Thriller', 'Quentin Tarantino', 99, 8.3, 1100],
  ['tt1853728', 'Django Unchained', 2012, M, 'Drama, Western', 'Quentin Tarantino', 165, 8.5, 1700],
  ['tt0361748', 'Inglourious Basterds', 2009, M, 'Adventure, Drama, War', 'Quentin Tarantino', 153, 8.4, 1500],
  ['tt0266697', 'Kill Bill: Vol. 1', 2003, M, 'Action, Crime, Thriller', 'Quentin Tarantino', 111, 8.2, 1200],
  ['tt7131622', 'Once Upon a Time... in Hollywood', 2019, M, 'Comedy, Drama', 'Quentin Tarantino', 161, 7.6, 900],
  ['tt0407887', 'The Departed', 2006, M, 'Crime, Drama, Thriller', 'Martin Scorsese', 151, 8.5, 1400],
  ['tt1130884', 'Shutter Island', 2010, M, 'Mystery, Thriller', 'Martin Scorsese', 138, 8.2, 1500],
  ['tt0993846', 'The Wolf of Wall Street', 2013, M, 'Biography, Comedy, Crime', 'Martin Scorsese', 180, 8.2, 1600],
  ['tt0099685', 'Goodfellas', 1990, M, 'Biography, Crime, Drama', 'Martin Scorsese', 145, 8.7, 1300],
  ['tt0477348', 'No Country for Old Men', 2007, M, 'Crime, Drama, Thriller', 'Ethan Coen, Joel Coen', 122, 8.2, 1100],
  ['tt0116282', 'Fargo', 1996, M, 'Crime, Drama, Thriller', 'Joel Coen, Ethan Coen', 98, 8.1, 720],
  ['tt0118715', 'The Big Lebowski', 1998, M, 'Comedy, Crime', 'Joel Coen, Ethan Coen', 117, 8.1, 870],
  ['tt1392190', 'Mad Max: Fury Road', 2015, M, 'Action, Adventure, Sci-Fi', 'George Miller', 120, 8.1, 1100],
  ['tt0780504', 'Drive', 2011, M, 'Action, Drama', 'Nicolas Winding Refn', 100, 7.8, 690],
  ['tt2872718', 'Nightcrawler', 2014, M, 'Crime, Drama, Thriller', 'Dan Gilroy', 117, 7.8, 600],
  ['tt7286456', 'Joker', 2019, M, 'Crime, Drama, Thriller', 'Todd Phillips', 122, 8.4, 1500],
  ['tt0133093', 'The Matrix', 1999, M, 'Action, Sci-Fi', 'Lana Wachowski, Lilly Wachowski', 136, 8.7, 2100],
  ['tt0172495', 'Gladiator', 2000, M, 'Action, Adventure, Drama', 'Ridley Scott', 155, 8.5, 1600],
  ['tt0078748', 'Alien', 1979, M, 'Horror, Sci-Fi', 'Ridley Scott', 117, 8.5, 950],
  ['tt0083658', 'Blade Runner', 1982, M, 'Action, Drama, Sci-Fi', 'Ridley Scott', 117, 8.1, 830],
  ['tt3659388', 'The Martian', 2015, M, 'Adventure, Drama, Sci-Fi', 'Ridley Scott', 144, 8.0, 950],
  ['tt0090605', 'Aliens', 1986, M, 'Action, Adventure, Sci-Fi', 'James Cameron', 137, 8.4, 760],
  ['tt0103064', 'Terminator 2: Judgment Day', 1991, M, 'Action, Sci-Fi', 'James Cameron', 137, 8.6, 1200],
  ['tt0120338', 'Titanic', 1997, M, 'Drama, Romance', 'James Cameron', 194, 7.9, 1300],
  ['tt0499549', 'Avatar', 2009, M, 'Action, Adventure, Fantasy', 'James Cameron', 162, 7.9, 1400],
  ['tt0062622', '2001: A Space Odyssey', 1968, M, 'Adventure, Sci-Fi', 'Stanley Kubrick', 149, 8.3, 720],
  ['tt0081505', 'The Shining', 1980, M, 'Drama, Horror', 'Stanley Kubrick', 146, 8.4, 1100],
  ['tt0066921', 'A Clockwork Orange', 1971, M, 'Crime, Sci-Fi', 'Stanley Kubrick', 136, 8.2, 880],
  ['tt0093058', 'Full Metal Jacket', 1987, M, 'Drama, War', 'Stanley Kubrick', 116, 8.3, 800],
  ['tt0057012', 'Dr. Strangelove', 1964, M, 'Comedy, War', 'Stanley Kubrick', 95, 8.4, 520],
  ['tt0107290', 'Jurassic Park', 1993, M, 'Action, Adventure, Sci-Fi', 'Steven Spielberg', 127, 8.2, 1100],
  ['tt0120815', 'Saving Private Ryan', 1998, M, 'Drama, War', 'Steven Spielberg', 169, 8.6, 1500],
  ['tt0108052', "Schindler's List", 1993, M, 'Biography, Drama, History', 'Steven Spielberg', 195, 9.0, 1500],
  ['tt0082971', 'Raiders of the Lost Ark', 1981, M, 'Action, Adventure', 'Steven Spielberg', 115, 8.4, 1050],
  ['tt0076759', 'Star Wars', 1977, M, 'Action, Adventure, Fantasy', 'George Lucas', 121, 8.6, 1400],
  ['tt0080684', 'The Empire Strikes Back', 1980, M, 'Action, Adventure, Fantasy', 'Irvin Kershner', 124, 8.7, 1400],
  ['tt0088763', 'Back to the Future', 1985, M, 'Adventure, Comedy, Sci-Fi', 'Robert Zemeckis', 116, 8.5, 1300],
  ['tt0109830', 'Forrest Gump', 1994, M, 'Drama, Romance', 'Robert Zemeckis', 142, 8.8, 2300],
  ['tt0095016', 'Die Hard', 1988, M, 'Action, Thriller', 'John McTiernan', 132, 8.2, 950],
  ['tt0110413', 'Léon: The Professional', 1994, M, 'Action, Crime, Drama', 'Luc Besson', 110, 8.5, 1250],
  ['tt0114814', 'The Usual Suspects', 1995, M, 'Crime, Drama, Mystery', 'Bryan Singer', 106, 8.5, 1150],
  ['tt0102926', 'The Silence of the Lambs', 1991, M, 'Crime, Drama, Thriller', 'Jonathan Demme', 118, 8.6, 1600],
  ['tt0120737', 'The Lord of the Rings: The Fellowship of the Ring', 2001, M, 'Action, Adventure, Drama', 'Peter Jackson', 178, 8.9, 2000],
  ['tt0167261', 'The Lord of the Rings: The Two Towers', 2002, M, 'Action, Adventure, Drama', 'Peter Jackson', 179, 8.8, 1800],
  ['tt0167260', 'The Lord of the Rings: The Return of the King', 2003, M, 'Action, Adventure, Drama', 'Peter Jackson', 201, 9.0, 2000],
  ['tt0241527', "Harry Potter and the Sorcerer's Stone", 2001, M, 'Adventure, Family, Fantasy', 'Chris Columbus', 152, 7.6, 900],
  ['tt1201607', 'Harry Potter and the Deathly Hallows: Part 2', 2011, M, 'Adventure, Family, Fantasy', 'David Yates', 130, 8.1, 950],
  ['tt0325980', 'Pirates of the Caribbean: The Curse of the Black Pearl', 2003, M, 'Action, Adventure, Fantasy', 'Gore Verbinski', 143, 8.1, 1200],
  ['tt0848228', 'The Avengers', 2012, M, 'Action, Sci-Fi', 'Joss Whedon', 143, 8.0, 1500],
  ['tt4154756', 'Avengers: Infinity War', 2018, M, 'Action, Adventure, Sci-Fi', 'Anthony Russo, Joe Russo', 149, 8.4, 1200],
  ['tt4154796', 'Avengers: Endgame', 2019, M, 'Action, Adventure, Drama', 'Anthony Russo, Joe Russo', 181, 8.4, 1300],
  ['tt0371746', 'Iron Man', 2008, M, 'Action, Adventure, Sci-Fi', 'Jon Favreau', 126, 7.9, 1150],
  ['tt2015381', 'Guardians of the Galaxy', 2014, M, 'Action, Adventure, Comedy', 'James Gunn', 121, 8.0, 1300],
  ['tt3501632', 'Thor: Ragnarok', 2017, M, 'Action, Adventure, Comedy', 'Taika Waititi', 130, 7.9, 800],
  ['tt1825683', 'Black Panther', 2018, M, 'Action, Adventure, Sci-Fi', 'Ryan Coogler', 134, 7.3, 850],
  ['tt1431045', 'Deadpool', 2016, M, 'Action, Comedy', 'Tim Miller', 108, 8.0, 1150],
  ['tt10872600', 'Spider-Man: No Way Home', 2021, M, 'Action, Adventure, Fantasy', 'Jon Watts', 148, 8.2, 900],
  ['tt0145487', 'Spider-Man', 2002, M, 'Action, Adventure, Sci-Fi', 'Sam Raimi', 121, 7.4, 850],
  ['tt4633694', 'Spider-Man: Into the Spider-Verse', 2018, M, 'Animation, Action, Adventure', 'Bob Persichetti, Peter Ramsey, Rodney Rothman', 117, 8.4, 650],
  ['tt0434409', 'V for Vendetta', 2005, M, 'Action, Drama, Sci-Fi', 'James McTeigue', 132, 8.1, 1200],
  ['tt1631867', 'Edge of Tomorrow', 2014, M, 'Action, Adventure, Sci-Fi', 'Doug Liman', 113, 7.9, 750],
  ['tt0470752', 'Ex Machina', 2014, M, 'Drama, Sci-Fi, Thriller', 'Alex Garland', 108, 7.7, 600],
  ['tt1454468', 'Gravity', 2013, M, 'Drama, Sci-Fi, Thriller', 'Alfonso Cuarón', 91, 7.7, 880],
  ['tt0206634', 'Children of Men', 2006, M, 'Action, Drama, Sci-Fi', 'Alfonso Cuarón', 109, 7.9, 550],
  ['tt1950186', 'Ford v Ferrari', 2019, M, 'Action, Biography, Drama', 'James Mangold', 152, 8.1, 450],
  ['tt6751668', 'Parasite', 2019, M, 'Drama, Thriller', 'Bong Joon Ho', 132, 8.5, 950],
  ['tt0364569', 'Oldboy', 2003, M, 'Action, Drama, Mystery', 'Park Chan-wook', 120, 8.3, 620],
  ['tt0317248', 'City of God', 2002, M, 'Crime, Drama', 'Fernando Meirelles, Kátia Lund', 130, 8.6, 800],
  ['tt0047478', 'Seven Samurai', 1954, M, 'Action, Drama', 'Akira Kurosawa', 207, 8.6, 370],
  ['tt2582802', 'Whiplash', 2014, M, 'Drama, Music', 'Damien Chazelle', 106, 8.5, 950],
  ['tt3783958', 'La La Land', 2016, M, 'Comedy, Drama, Music', 'Damien Chazelle', 128, 8.0, 700],
  ['tt0211915', 'Amélie', 2001, M, 'Comedy, Romance', 'Jean-Pierre Jeunet', 122, 8.3, 800],
  ['tt0414387', 'Pride & Prejudice', 2005, M, 'Drama, Romance', 'Joe Wright', 129, 7.8, 330],
  ['tt0332280', 'The Notebook', 2004, M, 'Drama, Romance', 'Nick Cassavetes', 123, 7.8, 620],
  ['tt0338013', 'Eternal Sunshine of the Spotless Mind', 2004, M, 'Drama, Romance, Sci-Fi', 'Michel Gondry', 108, 8.3, 1100],
  ['tt1798709', 'Her', 2013, M, 'Drama, Romance, Sci-Fi', 'Spike Jonze', 126, 8.0, 680],
  ['tt0335266', 'Lost in Translation', 2003, M, 'Comedy, Drama', 'Sofia Coppola', 102, 7.7, 480],
  ['tt0112471', 'Before Sunrise', 1995, M, 'Drama, Romance', 'Richard Linklater', 101, 8.1, 340],
  ['tt0381681', 'Before Sunset', 2004, M, 'Drama, Romance', 'Richard Linklater', 80, 8.1, 300],
  ['tt1065073', 'Boyhood', 2014, M, 'Drama', 'Richard Linklater', 165, 7.9, 380],
  ['tt4975722', 'Moonlight', 2016, M, 'Drama', 'Barry Jenkins', 111, 7.4, 330],
  ['tt5726616', 'Call Me by Your Name', 2017, M, 'Drama, Romance', 'Luca Guadagnino', 132, 7.8, 330],
  ['tt1045658', 'Silver Linings Playbook', 2012, M, 'Comedy, Drama, Romance', 'David O. Russell', 122, 7.7, 750],
  ['tt2278388', 'The Grand Budapest Hotel', 2014, M, 'Adventure, Comedy, Crime', 'Wes Anderson', 99, 8.1, 900],
  ['tt8946378', 'Knives Out', 2019, M, 'Comedy, Crime, Drama', 'Rian Johnson', 130, 7.9, 800],
  ['tt0120382', 'The Truman Show', 1998, M, 'Comedy, Drama', 'Peter Weir', 103, 8.2, 1200],
  ['tt0118799', 'Life Is Beautiful', 1997, M, 'Comedy, Drama, Romance', 'Roberto Benigni', 116, 8.6, 750],
  ['tt0120689', 'The Green Mile', 1999, M, 'Crime, Drama, Fantasy', 'Frank Darabont', 189, 8.6, 1400],
  ['tt0253474', 'The Pianist', 2002, M, 'Biography, Drama, Music', 'Roman Polanski', 150, 8.5, 900],
  ['tt2024544', '12 Years a Slave', 2013, M, 'Biography, Drama, History', 'Steve McQueen', 134, 8.1, 750],
  ['tt0758758', 'Into the Wild', 2007, M, 'Adventure, Biography, Drama', 'Sean Penn', 148, 8.1, 650],
  ['tt0180093', 'Requiem for a Dream', 2000, M, 'Drama', 'Darren Aronofsky', 102, 8.3, 900],
  ['tt0947798', 'Black Swan', 2010, M, 'Drama, Thriller', 'Darren Aronofsky', 108, 8.0, 800],
  ['tt0246578', 'Donnie Darko', 2001, M, 'Drama, Mystery, Sci-Fi', 'Richard Kelly', 113, 8.0, 850],
  ['tt0167404', 'The Sixth Sense', 1999, M, 'Drama, Mystery, Thriller', 'M. Night Shyamalan', 107, 8.2, 1100],
  ['tt0469494', 'There Will Be Blood', 2007, M, 'Drama', 'Paul Thomas Anderson', 158, 8.2, 650],
  ['tt1205489', 'Gran Torino', 2008, M, 'Drama', 'Clint Eastwood', 116, 8.1, 850],
  ['tt0050083', '12 Angry Men', 1957, M, 'Crime, Drama', 'Sidney Lumet', 96, 9.0, 900],
  ['tt0060196', 'The Good, the Bad and the Ugly', 1966, M, 'Adventure, Western', 'Sergio Leone', 178, 8.8, 800],
  ['tt0054215', 'Psycho', 1960, M, 'Horror, Mystery, Thriller', 'Alfred Hitchcock', 109, 8.5, 730],
  ['tt0047396', 'Rear Window', 1954, M, 'Mystery, Thriller', 'Alfred Hitchcock', 112, 8.5, 520],
  ['tt0070047', 'The Exorcist', 1973, M, 'Horror', 'William Friedkin', 122, 8.1, 470],
  ['tt1457767', 'The Conjuring', 2013, M, 'Horror, Mystery, Thriller', 'James Wan', 112, 7.5, 580],
  ['tt7784604', 'Hereditary', 2018, M, 'Drama, Horror, Mystery', 'Ari Aster', 127, 7.3, 400],
  ['tt5052448', 'Get Out', 2017, M, 'Horror, Mystery, Thriller', 'Jordan Peele', 104, 7.8, 700],
  ['tt1396484', 'It', 2017, M, 'Horror', 'Andy Muschietti', 135, 7.3, 620],
  ['tt0144084', 'American Psycho', 2000, M, 'Comedy, Crime, Horror', 'Mary Harron', 102, 7.6, 700],
  ['tt1119646', 'The Hangover', 2009, M, 'Comedy', 'Todd Phillips', 100, 7.7, 830],
  ['tt0829482', 'Superbad', 2007, M, 'Comedy', 'Greg Mottola', 113, 7.6, 610],
  ['tt0838283', 'Step Brothers', 2008, M, 'Comedy', 'Adam McKay', 98, 6.9, 310],
  ['tt1517268', 'Barbie', 2023, M, 'Adventure, Comedy, Fantasy', 'Greta Gerwig', 114, 6.8, 600],
  ['tt6710474', 'Everything Everywhere All at Once', 2022, M, 'Action, Adventure, Comedy', 'Daniel Kwan, Daniel Scheinert', 139, 7.8, 600],
  ['tt0114709', 'Toy Story', 1995, M, 'Animation, Adventure, Comedy', 'John Lasseter', 81, 8.3, 1100],
  ['tt0435761', 'Toy Story 3', 2010, M, 'Animation, Adventure, Comedy', 'Lee Unkrich', 103, 8.3, 900],
  ['tt1049413', 'Up', 2009, M, 'Animation, Adventure, Comedy', 'Pete Docter', 96, 8.3, 1100],
  ['tt0910970', 'WALL·E', 2008, M, 'Animation, Adventure, Family', 'Andrew Stanton', 98, 8.4, 1200],
  ['tt0266543', 'Finding Nemo', 2003, M, 'Animation, Adventure, Comedy', 'Andrew Stanton', 100, 8.2, 1100],
  ['tt0382932', 'Ratatouille', 2007, M, 'Animation, Adventure, Comedy', 'Brad Bird', 111, 8.1, 800],
  ['tt0317705', 'The Incredibles', 2004, M, 'Animation, Action, Adventure', 'Brad Bird', 115, 8.0, 800],
  ['tt2380307', 'Coco', 2017, M, 'Animation, Adventure, Comedy', 'Lee Unkrich', 105, 8.4, 600],
  ['tt2096673', 'Inside Out', 2015, M, 'Animation, Adventure, Comedy', 'Pete Docter', 95, 8.1, 800],
  ['tt0198781', 'Monsters, Inc.', 2001, M, 'Animation, Adventure, Comedy', 'Pete Docter', 92, 8.1, 1000],
  ['tt0126029', 'Shrek', 2001, M, 'Animation, Adventure, Comedy', 'Andrew Adamson, Vicky Jenson', 90, 7.9, 750],
  ['tt2948356', 'Zootopia', 2016, M, 'Animation, Adventure, Comedy', 'Byron Howard, Rich Moore', 108, 8.0, 550],
  ['tt0892769', 'How to Train Your Dragon', 2010, M, 'Animation, Action, Adventure', 'Dean DeBlois, Chris Sanders', 98, 8.1, 800],
  ['tt0110357', 'The Lion King', 1994, M, 'Animation, Adventure, Drama', 'Roger Allers, Rob Minkoff', 88, 8.5, 1150],
  ['tt2294629', 'Frozen', 2013, M, 'Animation, Adventure, Comedy', 'Chris Buck, Jennifer Lee', 102, 7.4, 650],
  ['tt0245429', 'Spirited Away', 2001, M, 'Animation, Adventure, Family', 'Hayao Miyazaki', 125, 8.6, 850],
  ['tt0119698', 'Princess Mononoke', 1997, M, 'Animation, Action, Adventure', 'Hayao Miyazaki', 134, 8.3, 430],
  ['tt0096283', 'My Neighbor Totoro', 1988, M, 'Animation, Family, Fantasy', 'Hayao Miyazaki', 86, 8.1, 380],
  ['tt0347149', "Howl's Moving Castle", 2004, M, 'Animation, Adventure, Family', 'Hayao Miyazaki', 119, 8.2, 450],
  ['tt0095327', 'Grave of the Fireflies', 1988, M, 'Animation, Drama, War', 'Isao Takahata', 89, 8.5, 310],
  ['tt5311514', 'Your Name.', 2016, M, 'Animation, Drama, Fantasy', 'Makoto Shinkai', 106, 8.4, 330],
  ['tt5323662', 'A Silent Voice', 2016, M, 'Animation, Drama, Romance', 'Naoko Yamada', 130, 8.1, 110],
  ['tt0094625', 'Akira', 1988, M, 'Animation, Action, Drama', 'Katsuhiro Otomo', 124, 8.0, 210],
  ['tt0118767', 'Brat', 1997, M, 'Action, Crime, Drama', 'Aleksey Balabanov', 100, 7.9, 30],
  ['tt0238883', 'Brat 2', 2000, M, 'Action, Comedy, Crime', 'Aleksey Balabanov', 127, 7.5, 25],
  ['tt2802154', 'Leviathan', 2014, M, 'Crime, Drama', 'Andrey Zvyagintsev', 140, 7.5, 55],
  ['tt0079944', 'Stalker', 1979, M, 'Drama, Sci-Fi', 'Andrei Tarkovsky', 162, 8.0, 150],
  ['tt0069293', 'Solaris', 1972, M, 'Drama, Mystery, Sci-Fi', 'Andrei Tarkovsky', 167, 8.0, 100],
  ['tt0091251', 'Come and See', 1985, M, 'Drama, Thriller, War', 'Elem Klimov', 142, 8.4, 100],
  ['tt0903747', 'Breaking Bad', 2008, S, 'Crime, Drama, Thriller', '', 49, 9.5, 2200],
  ['tt3032476', 'Better Call Saul', 2015, S, 'Crime, Drama', '', 46, 9.0, 650],
  ['tt0944947', 'Game of Thrones', 2011, S, 'Action, Adventure, Drama', '', 57, 9.2, 2300],
  ['tt7366338', 'Chernobyl', 2019, MS, 'Drama, History, Thriller', '', 330, 9.3, 900],
  ['tt0185906', 'Band of Brothers', 2001, MS, 'Action, Drama, History', '', 594, 9.4, 550],
  ['tt2356777', 'True Detective', 2014, S, 'Crime, Drama, Mystery', '', 55, 8.9, 700],
  ['tt1475582', 'Sherlock', 2010, S, 'Crime, Drama, Mystery', '', 88, 9.1, 1000],
  ['tt2442560', 'Peaky Blinders', 2013, S, 'Crime, Drama', '', 60, 8.8, 700],
  ['tt0141842', 'The Sopranos', 1999, S, 'Crime, Drama', '', 55, 9.2, 500],
  ['tt0306414', 'The Wire', 2002, S, 'Crime, Drama, Thriller', '', 59, 9.3, 380],
  ['tt5753856', 'Dark', 2017, S, 'Crime, Drama, Mystery', '', 60, 8.7, 470],
  ['tt2085059', 'Black Mirror', 2011, S, 'Drama, Mystery, Sci-Fi', '', 60, 8.7, 650],
  ['tt0475784', 'Westworld', 2016, S, 'Drama, Mystery, Sci-Fi', '', 62, 8.5, 530],
  ['tt11280740', 'Severance', 2022, S, 'Drama, Mystery, Sci-Fi', '', 55, 8.7, 300],
  ['tt4574334', 'Stranger Things', 2016, S, 'Drama, Fantasy, Horror', '', 51, 8.7, 1400],
  ['tt1190634', 'The Boys', 2019, S, 'Action, Comedy, Crime', '', 60, 8.7, 750],
  ['tt8111088', 'The Mandalorian', 2019, S, 'Action, Adventure, Fantasy', '', 40, 8.6, 600],
  ['tt3581920', 'The Last of Us', 2023, S, 'Action, Adventure, Drama', '', 50, 8.7, 600],
  ['tt10919420', 'Squid Game', 2021, S, 'Action, Drama, Mystery', '', 55, 8.0, 550],
  ['tt14452776', 'The Bear', 2022, S, 'Comedy, Drama', '', 30, 8.5, 250],
  ['tt13443470', 'Wednesday', 2022, S, 'Comedy, Crime, Fantasy', '', 50, 8.0, 380],
  ['tt1520211', 'The Walking Dead', 2010, S, 'Drama, Horror, Thriller', '', 44, 8.1, 1100],
  ['tt0386676', 'The Office', 2005, S, 'Comedy', '', 22, 9.0, 750],
  ['tt0108778', 'Friends', 1994, S, 'Comedy, Romance', '', 22, 8.9, 1100],
  ['tt0098904', 'Seinfeld', 1989, S, 'Comedy', '', 22, 8.9, 340],
  ['tt0460649', 'How I Met Your Mother', 2005, S, 'Comedy, Romance', '', 22, 8.3, 750],
  ['tt0898266', 'The Big Bang Theory', 2007, S, 'Comedy, Romance', '', 22, 8.2, 880],
  ['tt2861424', 'Rick and Morty', 2013, S, 'Animation, Adventure, Comedy', '', 23, 9.1, 600],
  ['tt0417299', 'Avatar: The Last Airbender', 2005, S, 'Animation, Action, Adventure', '', 23, 9.3, 380],
  ['tt0795176', 'Planet Earth', 2006, MS, 'Documentary, Family', '', 550, 9.4, 220],
  ['tt5491994', 'Planet Earth II', 2016, MS, 'Documentary', '', 300, 9.4, 160],
  ['tt0877057', 'Death Note', 2006, S, 'Animation, Crime, Drama', '', 24, 8.9, 420],
  ['tt2560140', 'Attack on Titan', 2013, S, 'Animation, Action, Adventure', '', 24, 9.1, 550],
  ['tt1355642', 'Fullmetal Alchemist: Brotherhood', 2009, S, 'Animation, Action, Adventure', '', 24, 9.1, 230],
  ['tt0213338', 'Cowboy Bebop', 1998, S, 'Animation, Action, Adventure', '', 24, 8.9, 140],
  ['tt0112159', 'Neon Genesis Evangelion', 1995, S, 'Animation, Action, Drama', '', 24, 8.5, 95],
  ['tt9335498', 'Demon Slayer: Kimetsu no Yaiba', 2019, S, 'Animation, Action, Adventure', '', 24, 8.6, 190],
  ['tt12343534', 'Jujutsu Kaisen', 2020, S, 'Animation, Action, Adventure', '', 24, 8.5, 130],
  ['tt0388629', 'One Piece', 1999, S, 'Animation, Action, Adventure', '', 24, 9.0, 240]
];

// Простой генератор с семенем: каждый запуск — те же оценки.
let seed = 20261215;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());

const PEOPLE = {
  kach: {
    genres: { Action: 1.1, 'Sci-Fi': 1, Crime: 0.9, Thriller: 0.8, War: 0.5, Mystery: 0.5, Drama: 0.1, Romance: -1.2, Musical: -1.2, Music: -0.6, Animation: -0.5, Family: -1, Comedy: -0.2, Documentary: 0.3 },
    people: { 'Christopher Nolan': 1, 'Denis Villeneuve': 0.9, 'David Fincher': 0.7, 'Quentin Tarantino': 0.6, 'Ridley Scott': 0.4 },
    series: 0.3,
    anime: -0.6,
    watch: 0.45
  },
  sonya: {
    genres: { Drama: 0.7, Romance: 1, Fantasy: 0.6, Animation: 0.6, Family: 0.3, Music: 0.6, Comedy: 0.2, Horror: -1.4, Action: -0.5, War: -0.5, Crime: -0.2, Thriller: -0.4, 'Sci-Fi': 0.1 },
    people: { 'Hayao Miyazaki': 1.3, 'Makoto Shinkai': 1, 'Richard Linklater': 0.8, 'Wes Anderson': 0.7, 'Damien Chazelle': 0.6, 'Sofia Coppola': 0.5 },
    series: 0,
    anime: 1.1,
    watch: 0.4
  },
  fastfood: {
    genres: { Comedy: 1.1, Horror: 0.8, Action: 0.6, Adventure: 0.5, Animation: 0.6, Fantasy: 0.3, 'Sci-Fi': 0.3, Drama: -0.6, History: -0.9, Biography: -0.7, War: -0.8, Documentary: -1, Romance: -0.2, Music: -0.3 },
    people: { 'Pete Docter': 0.6, 'James Gunn': 0.8, 'Anthony Russo': 0.6, 'Jordan Peele': 0.6, 'Todd Phillips': 0.5, 'Taika Waititi': 0.6 },
    series: 0.4,
    anime: -0.2,
    watch: 0.42
  }
};

function affinity(person, row) {
  const [, , year, type, genres, directors, , imdb] = row;
  const gs = genres.split(',').map((g) => g.trim());
  const g = gs.reduce((s, x) => s + (person.genres[x] ?? 0), 0) / gs.length;
  const d = directors.split(',').reduce((s, x) => s + (person.people[x.trim()] ?? 0), 0);
  const series = type === M ? 0 : person.series;
  const anime = gs.includes('Animation') && ['tt0245429', 'tt0119698', 'tt0096283', 'tt0347149', 'tt0095327', 'tt5311514', 'tt5323662', 'tt0094625', 'tt0877057', 'tt2560140', 'tt1355642', 'tt0213338', 'tt0112159', 'tt9335498', 'tt12343534', 'tt0388629'].includes(row[0]) ? person.anime : 0;
  const old = year < 1980 ? -0.3 : 0;
  return 1.1 * g + d + series + anime + old + 0.9 * (imdb - 8);
}

function rate(person) {
  const out = [];
  for (const row of TITLES) {
    const a = affinity(person, row);
    // Смотрят то, что нравится, — и известное: голоса прибавляют шансов.
    const pop = Math.log10(row[8]) - 2.6;
    const p = 1 / (1 + Math.exp(-(1.6 * a + 0.8 * pop - 0.6 + Math.log(person.watch / (1 - person.watch)))));
    if (rand() > p) continue;
    const r = Math.max(1, Math.min(10, Math.round(6.6 + 1.5 * a + 0.9 * gauss())));
    out.push({ row, rating: r });
  }
  return out;
}

const day = (k) => new Date(Date.UTC(2024, 0, 1) + k * 86400000 * 2.3).toISOString().slice(0, 10);
const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

function imdbCsv(rated) {
  const head = 'Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors';
  const lines = rated.map(({ row, rating }, k) => {
    const [id, title, year, type, genres, directors, runtime, imdb, votes] = row;
    return [id, rating, day(k), title, title, `https://www.imdb.com/title/${id}/`, type, imdb, runtime, year, genres, votes * 1000, `${year}-01-01`, directors]
      .map(csvCell)
      .join(',');
  });
  return `${head}\n${lines.join('\n')}\n`;
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 6) || 'x';

function letterboxdFiles(rated, wantRows) {
  const uri = (row) => `https://boxd.it/${slug(row[1])}${row[2] % 97}`;
  const ratings = ['Date,Name,Year,Letterboxd URI,Rating'];
  const watched = ['Date,Name,Year,Letterboxd URI'];
  const likes = ['Date,Name,Year,Letterboxd URI'];
  const watchlist = ['Date,Name,Year,Letterboxd URI'];
  rated.forEach(({ row, rating }, k) => {
    const stars = (Math.round(rating) / 2).toFixed(1).replace(/\.0$/, '');
    watched.push([day(k), row[1], row[2], uri(row)].map(csvCell).join(','));
    // Каждый пятый — посмотрен без оценки, как бывает в Letterboxd.
    if (k % 5 !== 3) ratings.push([day(k), row[1], row[2], uri(row), stars].map(csvCell).join(','));
    if (rating >= 9) likes.push([day(k), row[1], row[2], uri(row)].map(csvCell).join(','));
  });
  wantRows.forEach((row, k) => watchlist.push([day(k), row[1], row[2], uri(row)].map(csvCell).join(',')));
  return {
    'ratings.csv': `${ratings.join('\n')}\n`,
    'watched.csv': `${watched.join('\n')}\n`,
    'watchlist.csv': `${watchlist.join('\n')}\n`,
    'likes/films.csv': `${likes.join('\n')}\n`,
    'profile.csv': 'Date Joined,Username\n2024-01-01,sonya-test\n'
  };
}

// ZIP без библиотеки: deflate из zlib, CRC32 сами.
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8');
    const packed = deflateRawSync(raw);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, packed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const kach = rate(PEOPLE.kach);
const sonya = rate(PEOPLE.sonya);
const fastfood = rate(PEOPLE.fastfood);

writeFileSync(`${out}/kach-imdb.csv`, imdbCsv(kach));
writeFileSync(`${out}/fastfood-imdb.csv`, imdbCsv(fastfood));
// Соня: фильмы — в Letterboxd (он про фильмы), сериалы — в IMDb.
const sonyaFilms = sonya.filter(({ row }) => row[3] === M);
const sonyaSeries = sonya.filter(({ row }) => row[3] !== M);
const seen = new Set(sonya.map(({ row }) => row[0]));
const sonyaWant = TITLES.filter((row) => row[3] === M && !seen.has(row[0]) && affinity(PEOPLE.sonya, row) > 0.6).slice(0, 8);
writeFileSync(`${out}/sonya-letterboxd.zip`, zip(letterboxdFiles(sonyaFilms, sonyaWant)));
writeFileSync(`${out}/sonya-imdb.csv`, imdbCsv(sonyaSeries));

console.log(`kach ${kach.length}, sonya ${sonyaFilms.length} films + ${sonyaSeries.length} series, fastfood ${fastfood.length} — in ${out}`);
