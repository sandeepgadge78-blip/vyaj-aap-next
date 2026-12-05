# Phase 05J · स्थानिक व्यवहार अर्धवट राहिल्यावर recovery

मागील commit `9a0711e4e6fc002273a5e61dffd43b4af903a276`. या टप्प्याची व्याप्ती Node.js वरील synthetic ledger आहे. `openNodeFinancialService` ला मालकाची वैध session, App Lock, non-extractable AES key आणि दोन स्वतंत्र SQLite फाइलचे paths द्यावे लागतात. पहिल्या फाइलमध्ये encrypted ledger आणि दुसऱ्या फाइलमध्ये journal राहते. जुन्या SQLite स्वरूपांचे migration या टप्प्याबाहेर आहे.

## व्यवहार पुन्हा सुरू करणे

`initialize()` रिकामा ledger साठवते आणि तो पुन्हा वाचून journal मध्ये नोंदणी करते. त्या दोन कृतींमध्ये process थांबला तर `enrollExistingEmpty()` त्या आधीच साठवलेल्या रिकाम्या ledger ची नोंदणी पूर्ण करते. भरलेला ledger स्वीकारण्यासाठी या मार्गाचा वापर करता येत नाही.

`commit()` आधी journal मध्ये अपेक्षित encrypted नोंद साठवते. त्यानंतर SQL मध्ये सध्याची नोंद तंतोतंत जुळली तरच ती बदलते. लिहिलेली नोंद पुन्हा वाचून तिचे bytes, मालक, stream, revision आणि आर्थिक हिशोब तपासल्यावर journal मध्ये व्यवहार पूर्ण होतो. प्रक्रिया मध्येच थांबली किंवा caller ला उत्तर मिळाले नाही तर नवीन session मध्ये `inspectRecovery()` वापरा.

| स्थिती | अर्थ आणि पुढील कृती |
|---|---|
| `confirmed` | साठवलेला ledger आणि journal जुळतात. निकाल हरवला असेल तर सध्याच्या anchor सह मूळ transaction ID वापरून तोच व्यवहार पुन्हा पाठवता येतो. |
| `awaiting-write` | journal मध्ये नोंद आहे आणि ledger मध्ये अजून आधीची आवृत्ती आहे. |
| `candidate-observed` | अपेक्षित नोंद ledger मध्ये साठली आहे. journal मधील पुष्टी बाकी आहे. |

शेवटच्या दोन स्थितींमध्ये सामान्य read व commit थांबतात. मालकाने recovery निवडल्यावर `gate.authorizeCritical(session,'restore',pending.anchor,pin)` मधून मिळालेला एकदाच वापरता येणारा permit आणि तोच anchor `service.resumeRecovery(pending.anchor,permit)` ला द्या. सेवा नोंद आधीच साठली असल्यास फक्त तपासणी आणि पुष्टी करते. प्रत किंवा journal जुळत नसल्यास तपासणी थांबते.

## पडताळणी

- **PASS** · Node.js 22.16.0 आणि 24.22.3 या दोन्हींवर finance व data suite प्रत्येकी 265/265, शून्य skipped. यात 247 जुन्या आणि 18 नवीन चाचण्या आहेत. TypeScript 5.8.3 strict typecheck आणि वित्तीय core build पास.
- **PASS** · स्वतंत्र process ला SIGKILL देऊन नोंदणी, व्यवहार लेखन आणि अधिकृत recovery पुन्हा सुरू केली. CAS स्पर्धा, lock बदल, चुकीची key, बदललेले ciphertext आणि यश परतवूनही प्रत न साठवणारा adapter तपासला. रकमेची पडताळणी सुरक्षित JavaScript integer मर्यादेपेक्षा मोठ्या BigInt पैशांत केली.
- **PASS** · दोन्ही SQLite फाइल बंद असताना घेतलेल्या स्वतंत्र प्रतीत प्रलंबित व्यवहार पूर्ण केला. पुन्हा उघडल्यावर रक्कम आणि मूळ प्रत प्रलंबित असल्याचे पडताळले. Synthetic key स्वतंत्रपणे उपलब्ध होती.
- **PASS** · सर्व packages आणि tests मधील MJS वर syntax check आणि ESLint 9.39.1. तात्पुरत्या ESLint config मध्ये recommended नियम आणि Node/browser globals वापरले.
- **PASS** · Chromium 140.0.7339.0 वर विद्यमान IndexedDB चाचण्या 6/6 आणि web financial service 4/4. Firebase CLI 14.26.0 व स्थानिक Firestore Emulator 1.19.8 वर synthetic owner-probe rules suite 1/1.

## उर्वरित मर्यादा

Web service चा विद्यमान मार्ग स्वतंत्र आहे. IndexedDB मध्ये हा नवीन recovery journal जोडणे पुढील टप्पा आहे. वीज गेल्यावर device storage चे वर्तन, Android, live login, सुरक्षित key साठवण, सक्रिय database चा online backup, Drive restore आणि पूर्ण app चा production build **NOT TESTED**. App चे web व Android entry points अजून तयार होत आहेत. एकाच वेळी ledger आणि journal च्या जुन्या प्रती परत आणल्या गेल्यास त्या ओळखण्यासाठी दोन्हींपासून स्वतंत्र विश्वासार्ह नोंद लागते.
