# NilfCon Yılbaşı Meydanı 2027

Arkadaş grubu **NilfCon** için hazırlanmış, şifre korumalı, telefon ve masaüstü uyumlu, sıfır yapay zeka botlu 3D sanal yılbaşı buluşma alanı.

## Özellikler

- **Şifreli Özel Giriş**: Yalnızca `NILFCON_PASSWORD` (varsayılan: `nilfcon2027`) şifresini bilen arkadaşlar girebilir.
- **Sunucu Otoriteli Türkiye Saati (UTC+3)**: Geri sayım cihaz saatine değil sunucu saatine bağlıdır; hedef `2027-01-01T00:00:00+03:00`. `00:00` havai fişek kutlaması tüm oyunculara aynı anda tetiklenir.
- **8 Tematik Mekan (Sıfır AI Bot — Tamamen Gerçek Oyuncular)**:
  - **NilfCon Kahvehanesi**: Okey (başlayana 15 taş, 2×14 = 28 yuvalı ahşap ıstaka), Tavla, Pişti, Batak — sunucu otoriteli zar/kart/taş dağıtımı ve gizli eller.
  - **NilfCon Karting GP**: Drift/nitro sürüş fiziği, PvP yarış + tek kişilik Zamana Karşı.
  - **NilfCon Buz Pateni Pisti**: Süzülme/zıplama komboları, PvP & solo slalom.
  - **NilfCon Boks Ringi**: 1v1 PvP boks + tek kişilik kum torbası antrenmanı.
  - **NilfCon Kartopu Arenası**: Şarjlı kartopu PvP + hedef antrenmanı.
  - **NilfCon Kış Panayırı Çadırı**: Hedef atışı & Halka atma (Panayır Bileti ödülleri).
  - **NilfCon Arcade Salonu**: Sunucu fizikli Hava Hokeyi & Langırt.
  - **NilfCon Canlı DJ Sahnesi**: Kabine geçen kişi bölge müziğini belirler (4 hazır set + 16-pad canlı sampler, crossfader, LP/HP filtre, strob/sis).
- **Kopan Oyuncu Koltuk Kurtarma**: `sessionToken` ile 90 sn boyunca aynı masa, koltuk ve el korunur.
- **Zengin Chibi Avatar + 32+ Eşyalı Envanter & Hotbar**: Koca kafalı kısa karakterler, eldeki 3D eşyalar (çekirdek, salep, çay, maytap, konfeti, el feneri, megafon, gitar, darbuka, scooter, el kamerası...).
- **El Kamerası (POV + Vlog), Tripod Kameralar & Toplu Fotoğraf**: Dinamik formatlı video kaydı (`MediaRecorder.isTypeSupported`, `.mp4`/`.webm`) ve tek tıkla 3-2-1 flaşlı **Gece Yarısı Toplu Fotoğraf** PNG.
- **Tek Genel Chat** + baş üstü 3D sohbet balonu & Nametag.
- **Yaşayan Dünya**: 1:1 astronomik güneş/ay, koi balıklı süs havuzu, boids kuşları, takipçi evcil hayvanlar, meydan kedileri, scooterlar, banklar, kestane/salep arabası.
- **Tam Telefon / Mobil Arayüzü**: Sanal analog joystick, dokunmatik kamera, ergonomik aksiyon butonları ve safe-area desteği.

## Kurulum & Çalıştırma

```bash
npm install
cp .env.example .env
npm run dev
```

Tarayıcıda `http://localhost:5173` (masaüstü veya aynı ağdaki telefondan `http://<bilgisayar-ip>:5173`) adresini açın.

## Üretim Derlemesi

```bash
npm run typecheck
npm test
npm run build
npm start
```
