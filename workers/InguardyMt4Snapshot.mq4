#property strict

bool includeHistory;
int connectedAt;
datetime previousQuote;
string observedOffset = "";

string SafeField(string value)
{
   StringReplace(value, ";", ",");
   StringReplace(value, "\r", " ");
   StringReplace(value, "\n", " ");
   return value;
}

void WriteOrders(const int file, const int pool, const int count)
{
   for (int index = 0; index < count; index++)
   {
      if (!OrderSelect(index, SELECT_BY_POS, pool)) continue;
      if (OrderType() != OP_BUY && OrderType() != OP_SELL) continue;
      FileWrite(file, "trade", OrderTicket(), SafeField(OrderSymbol()), OrderType(),
                (long)OrderOpenTime(), (long)OrderCloseTime(), OrderLots(),
                OrderOpenPrice(), OrderClosePrice(), OrderStopLoss(), OrderTakeProfit(),
                OrderProfit(), OrderSwap(), OrderCommission());
   }
}

int OnInit()
{
   includeHistory = FileIsExist("inguardy-history.flag");
   int ready = FileOpen("inguardy-ready", FILE_WRITE | FILE_TXT);
   if (ready != INVALID_HANDLE) FileClose(ready);
   return EventSetTimer(1) ? INIT_SUCCEEDED : INIT_FAILED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
}

void OnTimer()
{
   if (!IsConnected() || AccountNumber() <= 0)
   {
      connectedAt = 0;
      return;
   }

   datetime quoteTime = TimeCurrent();
   if (previousQuote > 0 && quoteTime > previousQuote)
   {
      int difference = (int)(quoteTime - TimeGMT());
      int offset = (int)MathRound(difference / 900.0) * 900;
      if (MathAbs(offset) <= 50400 && MathAbs(offset - difference) <= 90)
         observedOffset = IntegerToString(offset);
   }
   previousQuote = quoteTime;
   if (connectedAt == 0) connectedAt = (int)GetTickCount();
   if (includeHistory && (int)GetTickCount() - connectedAt < 6500) return;

   int file = FileOpen("inguardy-snapshot.tmp", FILE_WRITE | FILE_CSV | FILE_UNICODE, ';');
   if (file == INVALID_HANDLE) return;

   FileWrite(file, "account", AccountNumber(), SafeField(AccountServer()), SafeField(AccountName()),
             SafeField(AccountCompany()), SafeField(AccountCurrency()), AccountBalance(),
             AccountEquity(), AccountProfit(), AccountMargin(), AccountFreeMargin(),
             AccountInfoInteger(ACCOUNT_TRADE_MODE), observedOffset);
   if (includeHistory)
   {
      WriteOrders(file, MODE_TRADES, OrdersTotal());
      WriteOrders(file, MODE_HISTORY, OrdersHistoryTotal());
   }
   FileWrite(file, "end");
   FileClose(file);
   FileMove("inguardy-snapshot.tmp", 0, "inguardy-snapshot.csv", FILE_REWRITE);
}
