# ⚽ Penalty Arena

**Kod yazanlar için bir penaltı atışları oyunu.** Botlara karşı oyna, botların birbiriyle oynamasını izle ya da JavaScript ile
kendi botunu yaz, sayfanın içinde dene, bir bağlantıyla paylaş. Sunucu yok, derleme adımı yok, bağımlılık yok.

[![tests](https://github.com/mervekarakus00/penalty-arena/actions/workflows/test.yml/badge.svg)](https://github.com/mervekarakus00/penalty-arena/actions/workflows/test.yml)
![lisans: MIT](https://img.shields.io/badge/lisans-MIT-green)
![bağımlılık yok](https://img.shields.io/badge/ba%C4%9F%C4%B1ml%C4%B1l%C4%B1k-yok-blue)

**▶ Oyna: <https://mervekarakus00.github.io/penalty-arena/>**  ·  [English README](README.md)

![Penalty Arena: stadyumda bir gol](docs/screenshot-play.png)

## Nedir?

Penaltı noktasındasın. Altı bölgeden birini seçersin, kaleci de altı bölgeden birine uzanır, **aynı anda**.
Bir seri her takımdan beş vuruştur. Kimse sonsuza dek tahmin edilemez: hangi düzene sahip olursan ol, akıllı bir rakip onu öğrenir.
Bu yüzden en iyi strateji bir *hamle* değil bir *karışım*dır; bu küçük oyun aynı zamanda bir oyun teorisi laboratuvarıdır.

* **Oyna:** "hep sola vurur"dan aklını okumaya çalışan bota kadar 12 bota karşı. Klavye: `Q W E / A S D`.
* **Arena:** her bot her botla yüzlerce seri oynar, paralel olarak. Sıralama, ikili karşılaşma matrisi ve stadyumda izleyebileceğin bir düello.
* **Bot Lab:** tarayıcıda bir bot yaz, satır numaralı hatalar al, bütün botlara karşı dene, kendin ona karşı oyna
  ve bir bağlantı olarak arkadaşına gönder. Başlamak için beş şablon var.
* **Pull request'ler çok hoş görülür:** bir bot, bir dosya ve bir satırdır. Bkz. [Botunu oyuna ekle](#botunu-oyuna-ekle).
* İngilizce ve Türkçe, ses, azaltılmış hareket desteği, telefonda çalışır, **çevrimdışı** çalışır.

<p>
<img src="docs/screenshot-arena.png" alt="Arena: sıralama ve ikili karşılaşma matrisi" width="49%">
<img src="docs/screenshot-lab.png" alt="Bot Lab: solda kod, sağda tüm botlara karşı sonuçlar" width="49%">
</p>

## Bir dakikada ilk botunu yaz

**Bot Lab**'ı aç, **Kontrol et ve çalıştır**'a bas, sonra birkaç satırı değiştir:

```js
function create(env) {
  return {
    name: 'Sneaky',
    kick(ctx) { return ctx.rng.pick([0, 2]); },   // hep üst köşelerden biri
    dive(ctx) {
      // rakibin şimdiye kadar en çok vurduğu yere uzan
      const count = [0, 0, 0, 0, 0, 0];
      ctx.theirKicks.forEach((z) => count[z]++);
      return count.indexOf(Math.max(...count));
    }
  };
}
```

Bölgeler satır satır numaralanır: üstte `0 1 2`, altta `3 4 5`. Botun rakibinin daha önce *ne yaptığını* görür (ne yapacağını asla) ve
belleğini bir seriden diğerine taşır. Tam başvuru **[docs/BOT_API.md](docs/BOT_API.md)** içinde (İngilizce).

Ya da terminalde çalıştır: `node tools/arena.js my-bot.js --versus`

## Botunu oyuna ekle

1. `community/bots/example-lazy-keeper.js` dosyasını `community/bots/<kullanıcı-adın>-<bot-adı>.js` olarak kopyala ve bilgileri doldur.
2. Dosyanın yolunu `community/manifest.js` içine ekle.
3. `node --test` çalıştır, sonra bir pull request aç.

Ayrıntılar ve kurallar **[CONTRIBUTING.md](CONTRIBUTING.md)** içinde. Botun herkesin Oyna menüsünde ve Arena'sında görünür. Daha fazla fikir (diller, sahalar, özellikler):
**[ROADMAP.md](ROADMAP.md)**.

## Otuz saniyede oyun teorisi

Vurucu kalecinin yanlış tahmin etmesini ister, kaleci doğru tahmin etmeyi. Böyle bir oyunda tahmin edilebilir her oyuncu
sömürülebilir; bu yüzden sömürülemez strateji **doğru oranlarda** rastgele olmaktır: *karma strateji dengesi*
(von Neumann, Nash). Bu oyun onu küçük bir doğrusal programlama çözücüsüyle tam olarak hesaplar, **Hakkında** sayfasında gösterir ve
**Equilibrium** adlı bir bot olarak sunar. Rakip ne yaparsa yapsın ortalamada başa baş kalmaktan kötü yapamaz (en güçlü botlara karşı serilerin
yaklaşık yarısını kazanır) ve kimseyi sömürmeye çalışmaz. Akıllı botların ölçüldüğü ölçüt odur: tablolardaki "kick edge" ve "keep edge",
ondan kaç puan iyi ya da kötü olunduğunu gösterir.

Gerçek oyuncular buna yaklaşır: binlerce profesyonel penaltıyı inceleyen bir çalışma, vurucuların ve kalecilerin seçimlerini
kuramın öngördüğüne çok yakın karıştırdığını buldu (Palacios-Huerta, *Professionals Play Minimax*, Review of Economic Studies, 2003).
Oyunun içindeki sayılar (ıskalama ve kurtarma olasılıkları) **eğlence için uydurulmuştur**: gerçek futbol istatistiği değildir.
`python3 tools/verify_solver.py` çözücüyü SciPy ile karşılaştırarak doğrular.

## Nasıl çalışır?

* **Düz JavaScript, klasik `<script>` dosyaları.** Paketleyici yok, framework yok, `npm install` yok. `index.html`'i aç, çalışır; klasörden bile.
* **Belirlenimci bir motor** (`js/core.js`): tohumlu rastgele sayılar, yani aynı tohum her zaman aynı maçı verir. Turnuvaları adil,
  hataları tekrarlanabilir yapan budur. Kurallar saf veridir (`js/rulesets.js`).
* **Botlar Web Worker'larda çalışır** (`js/runner.js`, `js/sandbox.js`): sayfaya erişim yok, depolama yok, ağ yok (worker içinde kaldırılır,
  sayfanın Content-Security-Policy'si de ayrıca yasaklar). Sonsuz döngü durdurulur. Bunun neyi koruyup neyi korumadığı için [SECURITY.md](SECURITY.md)'ye bak.
* **Stadyum** (`js/scene.js`) bir canvas üzerine kodla çizilir: seyirci, dalgalanan ağ, kaleci pozları; tüm sesler sentezlenir.
  Görsel, yazı tipi ya da ses dosyası yok.
* **90 otomatik test** (`node --test`): kurallar ve olasılıklar, denge (kimse sapmakla kazanamaz), her sahada her bot,
  tekrarlanabilirlik, sandbox, satır numarası eşleme, dil dosyaları ve güvenlik sözleri için koruma testleri.

```
index.html          sayfa               js/core.js        motor, çözücü, turnuva hesabı
css/style.css       görünüm             js/rulesets.js    dört saha (veri)
js/app.js, ui-*.js  arayüz              js/runner.js      worker'ın içinde çalışan kısım
js/scene.js         stadyum             js/sandbox.js     worker'larla konuşur (+ yedek yol)
js/lang-*.js        İngilizce, Türkçe   bots/             12 klasik bot
community/          herkesin botları    tests/, tools/    testler, komut satırı arenası, çözücü kontrolü
```

## Geliştirme

```bash
node --test                     # tüm testler (Node 20+)
node tools/arena.js             # terminalde bir turnuva
python3 -m http.server 8000     # ya da index.html'e çift tıkla
```

## Bu proje hakkında

[Merve Karakuş](https://github.com/mervekarakus00) tarafından, endüstri mühendisliği öğrencisi olarak, eğlenmek ve öğrenmek için yapıldı.
**Bir yapay zekâ asistanıyla ("vibe coding") hazırlandı** ve otomatik testlerle kontrol ediliyor.
Screeps, Battlesnake ve CodinGame gibi bot arenalarından ve penaltı atışlarının oyun teorisinden ilham alındı.

[MIT lisansı](LICENSE): kullan, değiştir, ders anlat. Bunun üzerine bir şey yaparsan görmeyi çok isterim.
