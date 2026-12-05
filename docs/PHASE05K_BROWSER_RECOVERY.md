# Phase 05K · Browser tab बंद झाल्यावर व्यवहाराची recovery

`openWebFinancialService` आता त्याच IndexedDB database मध्ये encrypted ledger आणि recovery journal वापरते. व्यवहार सुरू करण्यापूर्वी अपेक्षित नोंद journal मध्ये ठेवली जाते. सेवा ledger लिहिल्यावर प्रत पुन्हा वाचते. प्रत, journal आणि चालू session तपासूनच पुष्टी करते. Crypto आणि आर्थिक replay IndexedDB transaction च्या बाहेर होतात. जतन करण्याच्या क्षणी चालू नोंदीची तुलना आणि बदल एकाच readwrite transaction मध्ये होतात.

## पुन्हा उघडल्यावर

- `inspectRecovery()` मधील `confirmed` म्हणजे journal आणि ledger जुळले. उत्तर हरवले असेल तर सध्याचा anchor आणि मूळ transaction ID वापरून विनंती पुन्हा करता येते.
- `awaiting-write` मध्ये ledger लिहिणे बाकी असते. `candidate-observed` मध्ये नोंद आधीच साठवलेली असते आणि journal ची पुष्टी बाकी असते. दोन्ही स्थितींत सामान्य read आणि commit थांबतात.
- मालकाची नवीन session आणि त्याच key सह service उघडा. `authorizeCritical(session,'restore',pending.anchor,pin)` ने मिळालेली एकदाची परवानगी `resumeRecovery(pending.anchor,permit)` ला द्या. Browser आणि SQLite या दोन्हींसाठी आर्थिक नोंदी पडताळण्याचे नियम सामायिक आहेत.

## आधीचा browser डेटा

Schema v1 वरून v2 करताना नवीन object store मध्ये प्रत्येक जुन्या ledger साठी खूण ठेवली जाते. आधीच्या checkpoint चे bytes तसेच राहतात. `legacy` स्थितीतील ledger च्या पहिल्या read किंवा commit वेळी caller ने आधी जपलेला विश्वसनीय anchor आणि मूळ key लागते. पडताळणी यशस्वी झाल्यावरच journal मध्ये त्या ledger ची नोंद होते. जुनी session सामान्य कामांसाठी वापरता येते. अर्धवट व्यवहार पूर्ण करण्यासाठी App Lock लागतो. Upgrade दुसऱ्या tab मुळे अडला तर ती जुनी connection बंद झाल्यावर पुन्हा प्रयत्न करता येतो. v2 database पुन्हा उघडण्यासाठी v2 समजणारा client लागतो.

## प्रत्यक्ष चाचण्या

| तपासणी | निकाल |
|---|---|
| Chromium 140.0.7339.0, Playwright Core 1.57.0 · नवीन browser recovery चाचण्या | PASS · 18/18 |
| त्याच Chromium मधील आधीच्या IndexedDB आणि web financial service चाचण्या | PASS · 6/6 आणि 4/4 |
| Node.js 22.16.0 आणि 24.22.3 · finance आणि data regression | PASS · प्रत्येकी 265/265 |
| TypeScript 5.8.3 strict typecheck आणि वित्तीय core build | PASS |
| सर्व packages व tests मधील MJS syntax आणि ESLint 9.39.1 recommended नियम, Node/browser globals | PASS |
| स्थानिक Firestore Emulator 1.19.8, synthetic owner-probe rules | PASS · 1/1 |

Browser चाचणीने journal नोंद करण्याच्या आधी व नंतर, ledger लिहिणारी IndexedDB transaction सक्रिय असताना, लेखन पूर्ण झाल्यावर आणि पुष्टीनंतर tab प्रत्यक्ष बंद केली. Recovery चालू असतानाही tab बंद केली. नवीन tab मध्ये त्याच transaction ID ने पुन्हा विनंती करून balance, अचूक BigInt रक्कम आणि revision तपासले. दोन tabs मधील स्पर्धा, transaction abort, चुकीची key किंवा PIN, खराब प्रत आणि जुन्या डेटाचे upgrade तपासले.

चाचण्या पुन्हा चालवण्यासाठी TypeScript ने `tsc -p tsconfig.finance.json` पूर्ण करा. स्थानिक Chromium आणि `playwright-core` उपलब्ध असताना `VYAJ_TEST_CHROMIUM=/path/to/chromium node --test tests/browser/web-recovery.test.mjs` चालवा. Playwright ने बसवलेला Chromium असल्यास environment variable वगळता येतो. चाचणीचा server loopback वर चालतो आणि प्रत्येक test साठी स्वतंत्र browser context तयार होतो.

प्रत्यक्ष Samsung Internet/Android उपकरण, वीज खंडित होणे आणि पूर्ण ॲपचा production build **NOT TESTED**. या चाचणीत driver ने पुन्हा उघडलेल्या tab ला तीच synthetic key पुरवली. Ledger आणि journal एकाच browser origin मध्ये आहेत. Site data पुसल्यास किंवा दोन्ही नोंदी जुन्या प्रतींवर परत गेल्यास स्वतंत्र, पडताळलेला backup आणि पुनर्प्राप्त करता येणारी key लागते.
