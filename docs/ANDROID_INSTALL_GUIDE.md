# मोबाइलवर Android App कसा बनवायचा आणि Install कसा करायचा (Step-by-Step Guide)

तुमच्याकडे दोन सोपे मार्ग आहेत:

## मार्ग A: Android Studio शिवाय थेट मोबाइलवर Install (PWA App — ३० सेकंद)
`VYAJ INFINITY X` आधीच ऑफलाइन PWA (`manifest.webmanifest` + `sw.js` + `📱 अ‍ॅप इंस्टॉल करा`) म्हणून तयार आहे:
1. पीसी आणि मोबाइल एकाच Wi-Fi वर जोडा (किंवा HTTPS होस्टिंगवर `dist/web/` ठेवा).
2. पीसीवर चालवा: `npx vite preview --host`
3. मोबाइल Chrome मधून URL उघडा (HTTPS किंवा `adb reverse` द्वारे `http://localhost:4173`).
4. वरचा **"📱 अ‍ॅप इंस्टॉल करा"** बटण दाबा (किंवा Chrome मेनू -> **"Add to Home screen / Install app"**).
5. आता तुमच्या मोबाइल होम-स्क्रीनवर स्वतंत्र Full-Screen अ‍ॅप आयकॉन तयार होईल आणि ऑफलाइनसुद्धा चालेल.

## मार्ग B: खरी `.apk` फाइल बनवून मोबाइलवर Install करणे (Capacitor + Android Studio)
या पीसीवर Android SDK / Android Studio नसल्यास ज्या लॅपटॉपवर Android Studio आहे तिथे या पायऱ्या वापरा:

### पायरी १: आवश्यक सॉफ्टवेअर
- **Node.js 20+**
- **Java JDK 17+**
- **Android Studio** (Android SDK Platform 34+ आणि Build-Tools इंस्टॉल करा).

### पायरी २: Web Bundle तयार करा
```bash
npm ci
npm run android:prepare
```
यामुळे `dist/web/` तयार होते व `apps/android/capacitor.config.json` तपासले जाते.

### पायरी ३: Capacitor Android प्रोजेक्ट जोडा व Sync करा
(`@capacitor/android` पॅकेज तुमच्या संमतीने add करा):
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
npx cap sync android
```

### पायरी ४: `.apk` फाइल Build करा
- **Debug APK (थेट चाचणीसाठी):**
  ```bash
  cd android
  ./gradlew assembleDebug
  ```
  APK येथे तयार होईल: `android/app/build/outputs/apk/debug/app-debug.apk`
- **Signed Release APK (कायमस्वरूपी वापरासाठी):**
  `npx cap open android` -> **Android Studio** -> `Build > Generate Signed Bundle / APK > APK` -> तुमची Keystore वापरून Release APK बनवा.

### पायरी ५: मोबाइल फोनवर Install करणे
1. `.apk` फाइल WhatsApp / USB केबलने Android फोनमध्ये घ्या आणि टॅप करून **Install** दाबा ("Install unknown apps" परवानगी द्या).
2. किंवा USB Debugging ऑन करून पीसीवरून थेट Install करा:
   ```bash
   adb install -r android/app/build/outputs/apk/debug/app-debug.apk
   ```
3. अ‍ॅप उघडून ६ अंकी PIN सेट करा — त्यानंतर Encrypted IndexedDB + Backup Vault पूर्णपणे ऑफलाइन काम करेल.
