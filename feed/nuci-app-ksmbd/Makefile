# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=ksmbd
NUCI_APP_TITLE:=NuCI app: Network shares
NUCI_APP_DEPENDS:=+ksmbd-server
NUCI_APP_EXTRA_DEPENDS:=nuci-base (>=0.5.0-r3)
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
$(eval $(call BuildPackage,$(PKG_NAME)))
