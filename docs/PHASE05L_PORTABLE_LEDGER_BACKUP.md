# Phase 05L · Browser डेटा पुसल्यानंतर हिशोब परत मिळवणे

हा manual backup एका owner आणि stream मधील आर्थिक event log, पुष्टी झालेली revision आणि प्रलंबित व्यवहाराची स्थिती जतन करतो. Ledger आणि journal एकाच IndexedDB readonly transaction मध्ये वाचले जातात. त्यानंतर झालेले व्यवहार पुढील backup मध्ये येतात.

## फाइल तयार करणे

1. `packages/backup/src/browser-archive.mjs` मधील `createBackupRecoveryKey()` ने स्वतंत्र random recovery key तयार करा. ती backup फाइलपासून वेगळी जपा. ही key आणि backup दोन्ही असलेल्या व्यक्तीला त्या हिशोबातील नोंदी वाचता येतात.
2. चालू `openWebFinancialService` handle वर `backup.prepareExport(recoveryKey)` वापरा. त्यातून पुष्टी झालेले व्यवहार, प्रलंबित व्यवहारांची संख्या आणि दोन्ही स्थितीतील cash व bank ची एकत्रित शिल्लक BigInt पैशांत मिळते.
3. मालकाची परवानगी `gate.authorizeCritical(session,'export',plan.digest,pin)` ने घ्या. `plan.download(permit)` ने मिळणारा Blob browser मध्ये स्वतंत्र फाइल म्हणून जतन करा. फाइल देण्यापूर्वी सेवा त्यातील encrypted bytes पुन्हा वाचून पडताळते.

## फाइलमधून हिशोब उघडणे

1. स्वतंत्र रिकामे demo database निवडा. जुनी device key गमावली असेल तर `deriveRestoreLedgerKey(file,recoveryKey,owner,stream)` ने काढलेली non-extractable key वापरून `openWebFinancialService` उघडा. या मार्गात पुन्हा तीच स्थानिक key मिळवण्यासाठी ही मूळ restore फाइल आणि recovery key जपा.
2. `backup.previewRestore(file,recoveryKey)` ने फाइलचे प्रमाणीकरण, revision तपासणी आणि आर्थिक replay होतो. आढावा पाहताना आर्थिक नोंदी लिहिल्या जात नाहीत.
3. `gate.authorizeCritical(session,'restore',plan.digest,pin)` ची परवानगी `plan.apply(permit)` ला द्या. सेवा रिकाम्या owner/stream मध्ये ledger आणि journal एकाच transaction मध्ये जोडते व दोन्ही पुन्हा वाचून तपासते. तिथे कोणतीही जुनी नोंद असली तर restore थांबतो. `RESTORE_COMMITTED_RECHECK` मिळाल्यास लेखन झाले आहे. पुन्हा session उघडून `service.inspectRecovery()` तपासा.
4. पुष्टी बाकी असल्यास `service.inspectRecovery()` मधील नवीन `pending.anchor` वापरून त्या व्यवहारासाठी स्वतंत्र restore परवानगी घ्या आणि `service.resumeRecovery` वापरा. आर्थिक event IDs आणि क्रम कायम राहतात. स्थानिक encryption नव्याने झाल्यामुळे destination चे anchors बदलतात.

## फाइल स्वरूप आणि मर्यादा

Version 1 चा binary header `VYAJBKP1`, त्यानंतर 16-byte random salt, 12-byte nonce आणि AES-256-GCM ciphertext व tag असतात. Random 256-bit recovery key पासून HKDF-SHA-256 ने स्वतंत्र archive आणि restored-ledger keys मिळतात. Owner आणि stream हे key derivation मध्ये बांधलेले आहेत. Header प्रमाणित होतो. आर्थिक log, journal watermark, स्थिती आणि भारतातील backup ची तारीख encrypted भागात आहेत. प्रत्येक ledger ची विद्यमान मर्यादा 2,000 events आणि 8 MiB log आहे. एकावेळी जास्तीत जास्त 64 प्रलंबित events जपता येतात.

यात browser login, PIN, इतर streams, संलग्न कागदपत्रे किंवा Drive मधील फाइल समाविष्ट नाहीत. कोणती उपलब्ध फाइल सर्वांत अलीकडची आहे हे ठरवण्यासाठी स्वतंत्र backup सूची लागेल. Restore लक्ष्य रिकामे असणे आवश्यक आहे.

## चाचणी निकाल

| तपासणी | निकाल |
|---|---|
| Chromium 140 मध्ये नवीन backup चाचण्या | PASS · 9/9 |
| आधीच्या Chromium recovery, IndexedDB व web service चाचण्या | PASS · 18/18, 6/6, 4/4 |
| Node.js 22.16.0 आणि 24.22.3 वर finance व data suite | PASS · प्रत्येकी 268/268 |
| TypeScript 5.8.3 strict typecheck आणि financial core build | PASS |
| packages आणि tests मधील MJS syntax आणि ESLint | PASS |
| स्थानिक Firestore Emulator मधील owner-probe rules suite | PASS · 1/1 |

तीन स्वतंत्र चाचण्यांत Chromium ने फाइल डाउनलोड केली. त्याच demo origin चा site data पुसल्यावर IndexedDB ची यादी रिकामी आणि localStorage मधील खूण गायब असल्याचे तपासले. जुनी tab बंद केली. डिस्कवरील फाइल निवडून स्वतंत्र recovery key ने हिशोब परत मिळवला. पुन्हा tab उघडून पुष्टी झालेला, लेखन बाकी असलेला आणि फक्त पुष्टी बाकी असलेला व्यवहार पडताळला. बदललेली फाइल, चुकीची key, चुकीचा owner/stream, दोन tabs मधील स्पर्धा, transaction abort, नवीन नोंदींवर overwrite टाळणे आणि दुबार payment या स्थितीही तपासल्या.

प्रत्यक्ष Android/Samsung Internet, Google Drive, पाच तासांचे auto-backup, monthly retention आणि संपूर्ण ॲपचा production build **NOT TESTED**. नवीन API या टप्प्यात demo web financial service मध्ये आहे.
