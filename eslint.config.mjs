import globals from 'globals';
export default [{files:['app.mjs','src/*.mjs'],ignores:['eslint.config.mjs'],languageOptions:{ecmaVersion:2024,sourceType:'module',globals:{...globals.browser}},rules:{'no-undef':'error','no-import-assign':'error','no-unused-vars':['warn',{args:'none',caughtErrors:'none'}],'no-use-before-define':['error',{functions:false,classes:false,variables:false}]}}];
