# 第三十五課：註冊後自動登入

註冊表單先呼叫 `POST /auth/register`，成功後用這次的帳密呼叫 `POST /auth/login`。一般登入和註冊後登入都交給同一個 `handleLoggedIn`，由它保存 Access Token、顯示會員畫面並載入待辦事項。

```mermaid
flowchart LR
    A["送出註冊"] --> B["建立會員"]
    B -->|成功| C["呼叫既有登入 API"]
    B -->|失敗| D["留在註冊表單"]
    C -->|成功| E["建立登入狀態並顯示會員資料"]
    C -->|失敗| F["切到登入表單，預填 Email"]
```

可以先讀 [RegisterForm.vue](../frontend/src/components/RegisterForm.vue) 的 `submitRegistration`。註冊成功代表帳號已存在。如果後續登入失敗，頁面會提示重新登入，密碼欄留空。再看 [App.vue](../frontend/src/App.vue) 的 `handleLoggedIn`，了解兩種流程如何共用登入後初始化。

手動驗證時，用新 Email 註冊，再確認畫面直接出現「目前登入會員」，重新整理後仍維持登入。也可以在瀏覽器阻擋一次 `/auth/login`，確認註冊完成後回到登入表單並保留 Email。解除阻擋後，輸入密碼即可重試。
