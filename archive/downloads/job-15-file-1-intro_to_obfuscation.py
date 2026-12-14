
import base64 as _O0O

_0O0 = "fW4wMXRweXJjbjNfdDBuX3MxXzQ2M3M0YntDVVRD"

_OO0 = lambda _s: _O0O.b64encode(_s[::-1].encode()).decode()

_ = input("Enter the flag: ")

print("Correct!" if _OO0(_) == _0O0 else "Nope.")
