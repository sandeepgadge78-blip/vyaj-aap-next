# Browser ledger backup

Web financial service च्या `backup` API मधून एका मालकाचा एक ledger आणि त्याचा प्रलंबित व्यवहार स्वतंत्र encrypted फाइलमध्ये घेता येतो. आधी रक्कम तपासता येते. Export आणि restore साठी मालकाची स्वतंत्र PIN परवानगी लागते.

फाइलचे स्वरूप, recovery key, सेवा वापरण्याचा क्रम आणि Chromium मधील प्रत्यक्ष पडताळणी [Phase 05L च्या नोंदीत](../../docs/PHASE05L_PORTABLE_LEDGER_BACKUP.md) दिली आहे.

## पाच तासांनी स्थानिक प्रत

`handle.backup.vault` हे web financial service मधील स्थानिक सूचीचे API आहे. `prepareSchedule(recoveryKey,onError)` ने plan तयार करा. `gate.authorizeCritical(session,'export',plan.digest,pin)` मधील permit देऊन `await plan.start(permit)` करा. पहिली प्रत लगेच साठते. पहिल्या प्रयत्नातील त्रुटी start च्या Promise मध्ये मिळते. पुढील timer मधील त्रुटी onError ला मिळते आणि त्या session चे वेळापत्रक थांबते.

शेवटच्या यशस्वी तपासणीपासून पाच तास झाल्यावर सेवा त्याच owner आणि stream च्या event log, पुष्टीची revision आणि प्रलंबित व्यवहाराची स्थिती तपासते. यात बदल असेल तरच नवीन encrypted फाइल IndexedDB मध्ये जोडली जाते. फाइल आणि तपासणीची वेळ एकाच transaction मध्ये साठतात. दोन tabs एकाच काळात तपासणी करत असतील तर पहिल्या यशस्वी लेखनानंतर दुसरी tab पुन्हा प्रत जोडत नाही.

`await vault.list()` सर्वांत नवीन वेळेपासून जास्तीत जास्त 50 प्रतींच्या millisecond timestamps देते. पुढील पानासाठी शेवटची वेळ `list(before)` ला द्या. निवडलेल्या वेळेसाठी `prepareDownload(time)` फाइलचा SHA-256 पडताळते. त्या plan साठी स्वतंत्र export permit घेऊन `download(permit)` वापरल्यावर स्वतंत्र फाइल जतन करता येते.

हा timer चालू, अधिकृत session साठी आहे. `vault.stop()` किंवा handle बंद केल्यावर तो थांबतो. ॲप पुन्हा उघडून schedule अधिकृत केल्यावर मुदत उलटली असेल तर सध्याच्या हिशोबाची एकदा तपासणी होते. Recovery key कायमची browser मध्ये साठवली जात नाही. Browser चा site data पुसल्यास स्थानिक सूची आणि त्यातील प्रतीही पुसल्या जातात.

## १५-दिवस, मासिक कायमस्वरूपी आणि सुरक्षित साफसफाई (Phase 05N)

* **Half-monthly (`half-monthly`):** `halfMonthlyEnabled` चालू असताना प्रत्येक महिन्याच्या १५ तारखेला किंवा त्यानंतर (`Asia/Kolkata`) त्या महिन्याची checkpoint प्रत नोंदवली जाते (`prepareConfigureRetention` द्वारे ON/OFF करता येते).
* **Monthly permanent (`monthly-permanent`):** नवीन महिना सुरू झाल्यावर मागील महिन्याची शेवटची प्रत `VYAJBKP1` व `UnifiedLedger` ने तपासून आणि encrypted archive च्या प्रत्यक्ष business date ला महिन्याचा अखेरचा दिवस असून `pendingEvents === 0` असल्यासच कायमस्वरूपी म्हणून नोंदवली जाते; किंवा `prepareMonthlyFinal(secret, month, { pruneRedundant })` ने मालकाच्या `month-close` PIN परवानगीने थेट करता येते.
* **Emergency व Manual (`emergency` / `manual`):** `prepareSaveCopy(secret, tier)` द्वारे स्वतंत्र संरक्षित प्रती तयार होतात.
* **सुरक्षित साफसफाई (`preparePruneMonth`):** संबंधित महिन्याची कायमस्वरूपी प्रत (`SHA-256` + AEAD decrypt + `UnifiedLedger` पडताळणी + `pendingEvents === 0`) पुन्हा तपासल्याशिवाय कोणतीही जुनी तात्पुरती प्रत हटवली जात नाही. `monthly-permanent`, `emergency`, `manual`, सध्याची शेवटची working प्रत (`clock.saved`) आणि इतर महिन्यांच्या प्रती कधीही हटवल्या जात नाहीत.

## Demo Drive upload (Phase 05O)
Existing encrypted vault copy, its recovery key, and an explicitly provisioned `createDemoDriveTransport` adapter are required. Call `vault.prepareDriveUpload(time, recoveryKey, transport)`, record its returned `fileId`, authorize `export` for its digest with PIN, and call `plan.upload(permit)`. After an ambiguous result, prepare the same copy using the same file ID and obtain a new permit. Only use the 00-DEMO folder; never upload real data from this phase. See [Phase 05O status and resume checklist](../../docs/PHASE05O_DRIVE_DEMO_STATUS.md).

## Persistent demo Drive retry journal (Phase 05P)
The vault now persists the reserved file ID before upload and automatically reuses it for the same encrypted fingerprint and destination across tabs and reloads. `plan.receipt` and `vault.driveUploadStatus(time, transport)` expose pending/verified local status. A fresh PIN permit is required on retry; local success is recorded only after verified remote readback. Pending archive copies are protected from monthly pruning. See [Phase 05P status and resume checklist](../../docs/PHASE05P_DRIVE_JOURNAL_STATUS.md) for limitations and next steps.


## Phase 05 final readiness batch
- `createDriveFolderManager` exact approved seven-folder manifest तयार/पुन्हा वापरतो; PIN शिवाय folder creation नाही. Caller ने प्राप्त manifest टिकवून ठेवणे आवश्यक आहे.
- `createDriveTokenSession` GIS consent, exact drive.file scope, RAM-only token, timeout आणि expiry वापरतो. App lifecycle ने lock/background वेळी `clear()` जोडणे आवश्यक आहे.
- Demo transport fingerprint search करून existing remote ID शोधतो, duplicate ambiguity नाकारतो आणि readback तपासतो. Cross-device simultaneous creation मध्ये पूर्ण uniqueness guarantee नाही.
- Cleanup: encrypted month-end date आणि pending-free exact log-prefix proof आवश्यक. चुकीच्या तारखेची/वेगळ्या history ची प्रत हटवली जात नाही. हे फक्त isolated local demo साठी आहे; real destinations वर verification नसताना production cleanup मंजूर नाही.

[संपूर्ण Phase 05 readiness](../../docs/PHASE05_FINAL_READINESS.md).
