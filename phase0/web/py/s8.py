import hashlib, json, datetime
from faker import Faker
def run():
    f = Faker("en_US"); f.seed_instance(42)
    names = [f.name() for _ in range(50)]; addr = [f.address() for _ in range(20)]; mail = [f.email() for _ in range(20)]; comp = [f.company() for _ in range(20)]
    dob_now = [str(f.date_of_birth()) for _ in range(20)]
    f2 = Faker("en_US"); f2.seed_instance(42)
    dob_fixed = [str(f2.date_between(start_date=datetime.date(1960, 1, 1), end_date=datetime.date(2005, 12, 31))) for _ in range(20)]
    h = lambda L: hashlib.sha256("\n".join(L).encode()).hexdigest()[:16]
    import faker
    return {"faker": faker.VERSION, "names": h(names), "address": h(addr), "email": h(mail), "company": h(comp), "date_of_birth_relative_to_today": h(dob_now), "date_between_fixed_range": h(dob_fixed), "first_names": names[:3]}
if __name__ == "__main__": print(json.dumps(run()))
