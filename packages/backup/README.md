# Browser ledger backup

Web financial service च्या `backup` API मधून एका मालकाचा एक ledger आणि त्याचा प्रलंबित व्यवहार स्वतंत्र encrypted फाइलमध्ये घेता येतो. आधी रक्कम तपासता येते. Export आणि restore साठी मालकाची स्वतंत्र PIN परवानगी लागते.

फाइलचे स्वरूप, recovery key, सेवा वापरण्याचा क्रम आणि Chromium मधील प्रत्यक्ष पडताळणी [Phase 05L च्या नोंदीत](../../docs/PHASE05L_PORTABLE_LEDGER_BACKUP.md) दिली आहे.

## पाच तासांनी स्थानिक प्रत

`handle.backup.vault` हे web financial service मधील स्थानिक सूचीचे API आहे. `prepareSchedule(recoveryKey,onError)` ने plan तयार करा. `gate.authorizeCritical(session,'export',plan.digest,pin)` मधील permit देऊन `await plan.start(permit)` करा. पहिली प्रत लगेच साठते. पहिल्या प्रयत्नातील त्रुटी start च्या Promise मध्ये मिळते. पुढील timer मधील त्रुटी onError ला मिळते आणि त्या session चे वेळापत्रक थांबते.

शेवटच्या यशस्वी तपासणीपासून पाच तास झाल्यावर सेवा त्याच owner आणि stream च्या event log, पुष्टीची revision आणि प्रलंबित व्यवहाराची स्थिती तपासते. यात बदल असेल तरच नवीन encrypted फाइल IndexedDB मध्ये जोडली जाते. फाइल आणि तपासणीची वेळ एकाच transaction मध्ये साठतात. दोन tabs एकाच काळात तपासणी करत असतील तर पहिल्या यशस्वी लेखनानंतर दुसरी tab पुन्हा प्रत जोडत नाही.

`await vault.list()` सर्वांत नवीन वेळेपासून जास्तीत जास्त 50 प्रतींच्या millisecond timestamps देते. पुढील पानासाठी शेवटची वेळ `list(before)` ला द्या. निवडलेल्या वेळेसाठी `prepareDownload(time)` फाइलचा SHA-256 पडताळते. त्या plan साठी स्वतंत्र export permit घेऊन `download(permit)` वापरल्यावर स्वतंत्र फाइल जतन करता येते.

हा timer चालू, अधिकृत session साठी आहे. `vault.stop()` किंवा handle बंद केल्यावर तो थांबतो. ॲप पुन्हा उघडून schedule अधिकृत केल्यावर मुदत उलटली असेल तर सध्याच्या हिशोबाची एकदा तपासणी होते. Recovery key कायमची browser मध्ये साठवली जात नाही. Browser चा site data पुसल्यास स्थानिक सूची आणि त्यातील प्रतीही पुसल्या जातात. या टप्प्यात जुन्या प्रतींची आपोआप साफसफाई होत नाही.

Phase 05M मध्ये Chromium चे चाचणी घड्याळ पुढे नेऊन पाच तासांची सीमा, दोन tabs, प्रलंबित व्यवहार, रद्द केलेले लेखन, बंद session आणि पुन्हा उघडल्यावर तपासणी पडताळली. Chromium **42/42 PASS**, Node.js 22 व 24 **प्रत्येकी 268/268 PASS**, स्थानिक Firestore Emulator **1/1 PASS**. TypeScript, financial core build, ESLint व syntax checks **PASS**. प्रत्यक्ष Android/Samsung Internet, पाच तासांची वास्तविक device प्रतीक्षा आणि पूर्ण ॲपचा production build **NOT TESTED**.
