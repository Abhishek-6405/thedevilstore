"""Create an administrator through an interactive terminal."""
from getpass import getpass

from sqlalchemy import select

from .auth import EMAIL, hasher
from .db import database
from .models import Role, User


def main():
    email=input("Administrator email: ").strip().lower()
    name=input("Administrator name: ").strip()
    if not EMAIL.fullmatch(email) or len(email)>254 or not 2<=len(name)<=120:
        raise SystemExit("Enter a valid email and name.")
    password=getpass("Strong password (at least 16 characters): ")
    if not 16<=len(password)<=128 or password!=getpass("Confirm password: "):
        raise SystemExit("Passwords must match and contain 16–128 characters.")
    with database() as db:
        if db.scalar(select(User.id).where(User.email==email)):
            raise SystemExit("An account with that email already exists.")
        role=db.scalar(select(Role).where(Role.name=="admin"))
        if not role:
            raise SystemExit("Migrate and seed the database first.")
        db.add(User(name=name,email=email,password_hash=hasher.hash(password),role_id=role.id))
    print("Administrator account created.")


if __name__=="__main__":
    main()

