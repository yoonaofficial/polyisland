# 安全與金鑰防護

## 先分清楚：哪些本來就會公開，哪些絕對不能公開

這個網站是瀏覽器端程式。只要瀏覽器需要讀到的檔案，使用者就能在開發者工具或 GitHub 上看到，包括：

- `index.html`、`css/`、`js/`
- `js/firebase-config.js` 裡的 Firebase Web 設定：`apiKey`、`authDomain`、`projectId`、`storageBucket`、`messagingSenderId`、`appId`、`measurementId`
- 程式裡寫死的 Google Apps Script API 網址

Firebase Web 的 `apiKey` 不是密碼，也不是私人金鑰；它主要是讓 Firebase 知道「這個網頁要連到哪個專案」。真正決定別人能不能讀寫資料的是 Firebase Authentication 與 Firestore/Storage 安全規則。

絕對不要放進前端程式或 GitHub 的東西：

- 使用者密碼、管理員密碼
- Firebase service account JSON
- `private_key` / `BEGIN PRIVATE KEY`
- Google Cloud 服務帳號金鑰
- refresh token、access token、session cookie
- 付款、寄信、AI API 等服務的 secret key
- `.env` 裡的真正秘密值

只要是放在瀏覽器 JS 裡的 secret，都等於公開；需要保密的呼叫應改由後端、Cloud Functions 或受控的 Apps Script 處理。

## GitHub 上傳建議

- 若只是備份程式碼，repository 可以設為 Private。
- 若使用 GitHub Pages 發布網站，網站內容通常仍是公開可讀；Private repository 不等於網站程式碼保密。
- 不要把 ZIP 當成唯一備份；上傳解壓後的檔案並保留資料夾結構。
- 已外洩的真正 secret 不能只靠刪除檔案解決，因為 Git 歷史可能還留著；必須立刻到服務後台撤銷/輪替金鑰。

## Firebase 必做防護

### 1. Authentication 授權網域

在 Firebase Console → Authentication → Settings → Authorized domains，只保留需要的網域，例如你的 GitHub Pages 網域與正式網域。不要隨意加入陌生網域。

### 2. Firestore 安全規則

不要使用下面這種全開放規則：

```js
allow read, write: if true;
```

目前程式會查詢 `users` collection 做排行榜、好友與暱稱檢查，所以不能在未改程式前直接改成「只能讀自己的文件」，否則排行榜/好友/暱稱檢查會壞掉。

在尚未拆分公開資料前，至少先做到「未登入不能讀寫、登入者只能改自己的文件」：

```js
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read: if request.auth != null;
      allow create, update, delete: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```

注意：上面是相容目前程式的過渡規則。登入使用者仍可能讀到其他人的 `users` 文件內容，所以不要把密碼、付款資料、私密備註放進 `users` 文件。

長期建議拆成：

- `users/{uid}`：私人資料，只允許本人讀寫。
- `publicProfiles/{uid}`：排行榜需要的公開欄位，例如暱稱、XP、學習時間、程度；登入者可讀、本人可寫。
- 好友搜尋不要直接暴露所有 email；可改用好友代碼，或由後端查詢。

### 3. Storage 安全規則

若有使用 Firebase Storage，不要全開放讀寫。至少要求登入，並依使用者 uid 分資料夾限制寫入。

### 4. Google Cloud API key 限制

可在 Google Cloud Console 對 Firebase Web API key 設定 HTTP referrer 限制，只允許你的正式網域與 GitHub Pages 網域。設定前先確認所有正式/測試網域都列入，避免把自己的網站擋掉。

### 5. Apps Script API

程式裡的 Apps Script 網址本來就會公開，所以 Apps Script 端不能只靠「網址沒人知道」保護。白名單、課程權限、題庫寫入等重要判斷要在 Apps Script 或後端驗證身分與權限，不要只相信前端傳來的 email 或參數。

## 上傳前檢查清單

- [ ] 搜尋 `private_key`、`BEGIN PRIVATE KEY`、`password`、`secret`、`service_account`、`refresh_token`
- [ ] 確認沒有 `.env`、service account JSON、憑證檔
- [ ] Firebase Authorized domains 只保留需要的網域
- [ ] Firestore/Storage 規則不是全開放
- [ ] 用未登入與一般登入帳號各測一次：登入、地圖、排行榜、好友、進度儲存
- [ ] 若曾上傳真正 secret，先撤銷/輪替，再處理 Git 歷史
